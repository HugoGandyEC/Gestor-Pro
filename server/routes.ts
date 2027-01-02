import { Router, type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import type { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import {
  ensureMysqlSchema,
  getMysqlPool,
  getStateValue,
  hashPasswordScrypt,
  isMysqlConfigured,
  parseJsonColumn,
  setStateValue,
  toNumber,
  toText,
  verifyPasswordScrypt
} from './db.ts';

type EntityRecord = Record<string, unknown> & { id: string };

interface SessionEntry {
  userId: string;
  username: string;
  role: string;
  expiresAt: number;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const activeSessions = new Map<string, SessionEntry>();

interface PasswordResetEntry {
  userId: string;
  username: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

const RESET_CODE_TTL_MS = 15 * 60 * 1000;
const RESET_MAX_ATTEMPTS = 5;
const passwordResetTokens = new Map<string, PasswordResetEntry>();

const RECOVERY_RATE_WINDOW_MS = 15 * 60 * 1000;
const RECOVERY_RATE_LIMIT = 10;
const recoveryRateBuckets = new Map<string, number[]>();

function isRecoveryRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const recent = (recoveryRateBuckets.get(ipKey) || []).filter((ts) => now - ts < RECOVERY_RATE_WINDOW_MS);
  if (recent.length >= RECOVERY_RATE_LIMIT) {
    recoveryRateBuckets.set(ipKey, recent);
    return true;
  }
  recent.push(now);
  recoveryRateBuckets.set(ipKey, recent);
  return false;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, entry] of activeSessions.entries()) {
    if (entry.expiresAt <= now) {
      activeSessions.delete(token);
    }
  }
  for (const [userId, entry] of passwordResetTokens.entries()) {
    if (entry.expiresAt <= now) {
      passwordResetTokens.delete(userId);
    }
  }
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

function requireMysqlReady(_req: Request, res: Response, next: NextFunction): void {
  if (!isMysqlConfigured()) {
    res.status(503).json({
      message: 'Banco de dados MySQL local não configurado. Defina MYSQL_DATABASE e MYSQL_USER no arquivo .env do servidor.'
    });
    return;
  }
  void ensureMysqlSchema()
    .then(() => next())
    .catch((err: unknown) => {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : 'UNKNOWN';
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[FIRE GESTÃO][MySQL] Falha ao inicializar/conectar (${code}): ${msg}`);
      res.status(503).json({
        message: 'Não foi possível conectar ao banco de dados MySQL local. Verifique se o serviço MySQL está em execução e se as credenciais do .env estão corretas.'
      });
    });
}

export function requireApiAuth(req: Request, res: Response, next: NextFunction): void {
  const configuredToken = (process.env.API_TOKEN || '').trim();
  const bearer = extractBearerToken(req);

  if (bearer) {
    pruneExpiredSessions();
    if (configuredToken && constantTimeEquals(bearer, configuredToken)) {
      next();
      return;
    }
    const session = activeSessions.get(bearer);
    if (session && session.expiresAt > Date.now()) {
      next();
      return;
    }
  }

  // Se API_TOKEN está configurado no servidor, o token ou sessão autenticada é obrigatório
  if (configuredToken) {
    res.status(401).json({
      message: 'Autenticação obrigatória. Informe um token válido ou faça login no sistema.'
    });
    return;
  }

  // Mesmo sem API_TOKEN estático, exige cabeçalho anti-CSRF em chamadas de mesma origem
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') {
    next();
    return;
  }

  res.status(401).json({
    message: 'Autenticação necessária para acessar este recurso da API.'
  });
}

function ensureRecordObject(body: unknown, fallbackIdPrefix: string): EntityRecord | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const obj = { ...(body as Record<string, unknown>) };
  const id = typeof obj.id === 'string' && obj.id.trim().length > 0
    ? obj.id.trim().slice(0, 120)
    : `${fallbackIdPrefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  return { ...obj, id };
}

function handleDbError(res: Response, err: unknown, fallbackMessage: string): void {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[FIRE GESTÃO][MySQL] Erro em operação (${code || 'SQL'}): ${msg}`);
  if (code === 'ER_DUP_ENTRY') {
    res.status(409).json({ message: 'Registro duplicado já existente no banco de dados.' });
    return;
  }
  if (code === 'ECONNREFUSED' || code === 'PROTOCOL_CONNECTION_LOST' || code === 'ER_ACCESS_DENIED_ERROR') {
    res.status(503).json({ message: 'Banco de dados MySQL temporariamente indisponível.' });
    return;
  }
  res.status(500).json({ message: fallbackMessage });
}

const ALLOWED_STATE_KEYS = new Set<string>([
  'company_settings',
  'supplier_product_mappings',
  'stock_import_records',
  'service_catalog',
  'checklist_templates',
  'warranty_policies',
  'card_operators',
  'card_rates',
  'sequence_settings',
  'setup_costs',
  'customer_tickets',
  'audit_logs',
  'product_taxonomies',
  'pagbank_transactions',
  'whatsapp_desk_state',
  'ai_assistant_config'
]);

export function createMysqlApiRouter(): Router {
  const router = Router();

  // =========================================================================
  // AUTENTICAÇÃO CONTRA MYSQL (scrypt + sessão Bearer em memória)
  // =========================================================================
  router.post('/auth/login', requireMysqlReady, async (req: Request, res: Response) => {
    try {
      const identifier = toText(req.body?.identifier || req.body?.username, 255).trim().toLowerCase();
      const password = toText(req.body?.password, 255).trim();

      if (!identifier) {
        res.status(400).json({ message: 'Informe seu usuário ou e-mail cadastrado.' });
        return;
      }

      const pool = getMysqlPool();
      const [authRows] = await pool.execute<RowDataPacket[]>(
        "SELECT id, username, email, name, role, active, password_hash, payload FROM auth_users WHERE LOWER(username) = ? OR LOWER(email) = ? OR (? = 'administrador' AND LOWER(username) = 'admin') LIMIT 1",
        [identifier, identifier, identifier]
      );

      if (authRows.length > 0) {
        const row = authRows[0];
        if (!row.active) {
          res.status(403).json({ message: 'Este usuário está inativo. Contate o administrador.' });
          return;
        }
        const storedHash = String(row.password_hash || '');
        if (storedHash && !verifyPasswordScrypt(password, storedHash)) {
          res.status(401).json({ message: 'Senha incorreta para este usuário.' });
          return;
        }
        const userPayload = parseJsonColumn<Record<string, unknown>>(row.payload);
        delete userPayload.password;

        const token = crypto.randomBytes(32).toString('hex');
        activeSessions.set(token, {
          userId: String(row.id),
          username: String(row.username),
          role: String(row.role),
          expiresAt: Date.now() + SESSION_TTL_MS
        });

        res.json({ token, user: userPayload });
        return;
      }

      res.status(401).json({ message: 'Usuário não encontrado ou credenciais inválidas.' });
    } catch (err) {
      handleDbError(res, err, 'Erro ao autenticar usuário no banco MySQL.');
    }
  });

  router.post('/auth/logout', (req: Request, res: Response) => {
    const bearer = extractBearerToken(req);
    if (bearer) {
      activeSessions.delete(bearer);
    }
    res.status(204).end();
  });

  // Solicitação de código temporário de recuperação de senha (15 min, uso único, rate-limited)
  router.post('/auth/forgot-password', requireMysqlReady, async (req: Request, res: Response) => {
    try {
      const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
      if (isRecoveryRateLimited(clientIp)) {
        res.status(429).json({
          message: 'Muitas tentativas de recuperação. Aguarde alguns minutos antes de tentar novamente.'
        });
        return;
      }

      const identifier = toText(req.body?.identifier || req.body?.username || req.body?.email, 255).trim().toLowerCase();
      if (!identifier) {
        res.status(400).json({ message: 'Informe seu usuário ou e-mail cadastrado.' });
        return;
      }

      pruneExpiredSessions();
      const pool = getMysqlPool();
      const [authRows] = await pool.execute<RowDataPacket[]>(
        "SELECT id, username, email, name, active FROM auth_users WHERE LOWER(username) = ? OR LOWER(email) = ? OR (? = 'administrador' AND LOWER(username) = 'admin') LIMIT 1",
        [identifier, identifier, identifier]
      );

      if (authRows.length > 0 && authRows[0].active) {
        const row = authRows[0];
        const code = String(crypto.randomInt(100000, 1000000));
        passwordResetTokens.set(String(row.id), {
          userId: String(row.id),
          username: String(row.username),
          codeHash: sha256Hex(code),
          expiresAt: Date.now() + RESET_CODE_TTL_MS,
          attempts: 0
        });
        console.info(
          `[FIRE GESTÃO][Recuperação de Senha] Código temporário gerado para o usuário "${String(row.username)}" (válido por 15 min): ${code}`
        );
      }

      res.json({
        success: true,
        expiresInMinutes: 15,
        message:
          'Se o usuário ou e-mail informado estiver ativo, um código de verificação de 6 dígitos válido por 15 minutos foi gerado. Solicite o código ao administrador do sistema para concluir a redefinição.'
      });
    } catch (err) {
      handleDbError(res, err, 'Erro ao iniciar recuperação de senha.');
    }
  });

  // Confirmação e redefinição segura da senha no MySQL com hash scrypt
  router.post('/auth/reset-password', requireMysqlReady, async (req: Request, res: Response) => {
    try {
      const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
      if (isRecoveryRateLimited(clientIp)) {
        res.status(429).json({
          message: 'Muitas tentativas de redefinição. Aguarde alguns minutos e tente novamente.'
        });
        return;
      }

      const identifier = toText(req.body?.identifier || req.body?.username || req.body?.email, 255).trim().toLowerCase();
      const resetCode = toText(req.body?.code || req.body?.token, 64).trim();
      const recoveryKey = toText(req.body?.recoveryKey, 255).trim();
      const newPassword = toText(req.body?.newPassword, 128);

      if (!identifier) {
        res.status(400).json({ message: 'Informe seu usuário ou e-mail cadastrado.' });
        return;
      }
      if (newPassword.trim().length < 6) {
        res.status(400).json({ message: 'A nova senha deve ter no mínimo 6 caracteres.' });
        return;
      }
      if (!resetCode && !recoveryKey) {
        res.status(400).json({ message: 'Informe o código de 6 dígitos ou a chave de recuperação do servidor.' });
        return;
      }

      pruneExpiredSessions();
      const pool = getMysqlPool();
      const [authRows] = await pool.execute<RowDataPacket[]>(
        "SELECT id, username, email, name, role, active, payload FROM auth_users WHERE LOWER(username) = ? OR LOWER(email) = ? OR (? = 'administrador' AND LOWER(username) = 'admin') LIMIT 1",
        [identifier, identifier, identifier]
      );

      if (authRows.length === 0 || !authRows[0].active) {
        res.status(400).json({ message: 'Código de recuperação inválido, expirado ou usuário inativo.' });
        return;
      }

      const row = authRows[0];
      const userId = String(row.id);
      let authorized = false;

      if (recoveryKey) {
        const configuredRecoveryKey = (process.env.PASSWORD_RECOVERY_KEY || '').trim();
        if (configuredRecoveryKey && constantTimeEquals(recoveryKey, configuredRecoveryKey)) {
          authorized = true;
        }
      }

      if (!authorized && resetCode) {
        const entry = passwordResetTokens.get(userId);
        if (entry && entry.expiresAt > Date.now()) {
          if (entry.attempts >= RESET_MAX_ATTEMPTS) {
            passwordResetTokens.delete(userId);
          } else if (constantTimeEquals(sha256Hex(resetCode), entry.codeHash)) {
            authorized = true;
            passwordResetTokens.delete(userId);
          } else {
            entry.attempts += 1;
            if (entry.attempts >= RESET_MAX_ATTEMPTS) {
              passwordResetTokens.delete(userId);
            }
          }
        }
      }

      if (!authorized) {
        res.status(400).json({
          message: 'Código de recuperação inválido ou expirado. Solicite um novo código e tente novamente.'
        });
        return;
      }

      const newHash = hashPasswordScrypt(newPassword);
      const userPayload = parseJsonColumn<Record<string, unknown>>(row.payload);
      delete userPayload.password;

      await pool.execute(
        'UPDATE auth_users SET password_hash = ?, payload = ? WHERE id = ?',
        [newHash, JSON.stringify(userPayload), userId]
      );

      // Revoga todas as sessões antigas do usuário após a troca de senha
      for (const [token, session] of activeSessions.entries()) {
        if (session.userId === userId) {
          activeSessions.delete(token);
        }
      }
      passwordResetTokens.delete(userId);

      res.json({
        success: true,
        message: 'Senha redefinida com sucesso! Você já pode entrar com sua nova senha.'
      });
    } catch (err) {
      handleDbError(res, err, 'Erro ao redefinir senha no banco MySQL.');
    }
  });

  // Todas as rotas de negócio abaixo exigem MySQL configurado e autenticação válida
  router.use(requireMysqlReady, requireApiAuth);

  // =========================================================================
  // 1. ORDENS DE SERVIÇO (/api/ordens-servico)
  // =========================================================================
  router.get('/ordens-servico', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (typeof req.query.status === 'string' && req.query.status.trim()) {
        clauses.push('status = ?');
        params.push(req.query.status.trim());
      }
      if (typeof req.query.monthYear === 'string' && req.query.monthYear.trim()) {
        clauses.push('(open_date LIKE ? OR completion_date LIKE ?)');
        const prefix = `${req.query.monthYear.trim()}%`;
        params.push(prefix, prefix);
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT payload FROM service_orders ${whereSql} ORDER BY created_at DESC`,
        params
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar ordens de serviço.');
    }
  });

  router.get('/ordens-servico/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM service_orders WHERE id = ? LIMIT 1',
        [req.params.id]
      );
      if (rows.length === 0) {
        res.status(404).json({ message: 'Ordem de serviço não encontrada.' });
        return;
      }
      res.json(parseJsonColumn(rows[0].payload));
    } catch (err) {
      handleDbError(res, err, 'Erro ao buscar ordem de serviço.');
    }
  });

  router.post('/ordens-servico', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'os');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para ordem de serviço.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute<ResultSetHeader>(
        `INSERT INTO service_orders
          (id, code, client_id, client_name, employee_id, status, payment_status, open_date, completion_date, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          code = VALUES(code), client_id = VALUES(client_id), client_name = VALUES(client_name),
          employee_id = VALUES(employee_id), status = VALUES(status), payment_status = VALUES(payment_status),
          open_date = VALUES(open_date), completion_date = VALUES(completion_date), payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.code, 64),
          toText(rec.clientId, 120),
          toText(rec.clientName, 255),
          toText(rec.employeeId, 120),
          toText(rec.status, 64),
          toText(rec.paymentStatus || 'pendente', 32),
          toText(rec.openDate, 32),
          toText(rec.completionDate, 32),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao salvar ordem de serviço.');
    }
  });

  router.put('/ordens-servico/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para atualização.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM service_orders WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute<ResultSetHeader>(
        `INSERT INTO service_orders
          (id, code, client_id, client_name, employee_id, status, payment_status, open_date, completion_date, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          code = VALUES(code), client_id = VALUES(client_id), client_name = VALUES(client_name),
          employee_id = VALUES(employee_id), status = VALUES(status), payment_status = VALUES(payment_status),
          open_date = VALUES(open_date), completion_date = VALUES(completion_date), payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.code, 64),
          toText(merged.clientId, 120),
          toText(merged.clientName, 255),
          toText(merged.employeeId, 120),
          toText(merged.status, 64),
          toText(merged.paymentStatus || 'pendente', 32),
          toText(merged.openDate, 32),
          toText(merged.completionDate, 32),
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar ordem de serviço.');
    }
  });

  router.delete('/ordens-servico/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM service_orders WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir ordem de serviço.');
    }
  });

  // =========================================================================
  // 2. VENDAS DIRETAS (/api/vendas)
  // =========================================================================
  router.get('/vendas', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (typeof req.query.status === 'string' && req.query.status.trim()) {
        clauses.push('status = ?');
        params.push(req.query.status.trim());
      }
      if (typeof req.query.monthYear === 'string' && req.query.monthYear.trim()) {
        clauses.push('sale_date LIKE ?');
        params.push(`${req.query.monthYear.trim()}%`);
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT payload FROM direct_sales ${whereSql} ORDER BY created_at DESC`,
        params
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar vendas.');
    }
  });

  router.get('/vendas/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM direct_sales WHERE id = ? LIMIT 1',
        [req.params.id]
      );
      if (rows.length === 0) {
        res.status(404).json({ message: 'Venda não encontrada.' });
        return;
      }
      res.json(parseJsonColumn(rows[0].payload));
    } catch (err) {
      handleDbError(res, err, 'Erro ao buscar venda.');
    }
  });

  router.post('/vendas', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'sale');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para venda.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO direct_sales
          (id, code, client_id, client_name, employee_id, status, payment_status, sale_date, total, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          code = VALUES(code), client_id = VALUES(client_id), client_name = VALUES(client_name),
          employee_id = VALUES(employee_id), status = VALUES(status), payment_status = VALUES(payment_status),
          sale_date = VALUES(sale_date), total = VALUES(total), payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.code, 64),
          toText(rec.clientId, 120),
          toText(rec.clientName, 255),
          toText(rec.employeeId, 120),
          toText(rec.status || 'ativa', 32),
          toText(rec.paymentStatus || 'pendente', 32),
          toText(rec.date, 32),
          toNumber(rec.total),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao salvar venda.');
    }
  });

  router.put('/vendas/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para atualização de venda.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM direct_sales WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO direct_sales
          (id, code, client_id, client_name, employee_id, status, payment_status, sale_date, total, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          code = VALUES(code), client_id = VALUES(client_id), client_name = VALUES(client_name),
          employee_id = VALUES(employee_id), status = VALUES(status), payment_status = VALUES(payment_status),
          sale_date = VALUES(sale_date), total = VALUES(total), payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.code, 64),
          toText(merged.clientId, 120),
          toText(merged.clientName, 255),
          toText(merged.employeeId, 120),
          toText(merged.status || 'ativa', 32),
          toText(merged.paymentStatus || 'pendente', 32),
          toText(merged.date, 32),
          toNumber(merged.total),
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar venda.');
    }
  });

  router.delete('/vendas/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM direct_sales WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir venda.');
    }
  });

  // =========================================================================
  // 3. PDV / CAIXA (/api/pdv/sessoes, /api/pdv/movimentacoes, /api/pdv/recibos)
  // =========================================================================
  router.get('/pdv/sessoes', async (_req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM cash_sessions ORDER BY opened_at DESC, created_at DESC'
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar sessões de caixa.');
    }
  });

  router.post('/pdv/sessoes', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'cx');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para sessão de caixa.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO cash_sessions (id, code, terminal_name, status, opened_at, closed_at, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          code = VALUES(code), terminal_name = VALUES(terminal_name), status = VALUES(status),
          opened_at = VALUES(opened_at), closed_at = VALUES(closed_at), payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.code, 64),
          toText(rec.terminalName, 120),
          toText(rec.status || 'aberto', 32),
          toText(rec.openedAt, 64),
          toText(rec.closedAt, 64),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao criar sessão de caixa.');
    }
  });

  router.put('/pdv/sessoes/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para sessão de caixa.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM cash_sessions WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO cash_sessions (id, code, terminal_name, status, opened_at, closed_at, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          code = VALUES(code), terminal_name = VALUES(terminal_name), status = VALUES(status),
          opened_at = VALUES(opened_at), closed_at = VALUES(closed_at), payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.code, 64),
          toText(merged.terminalName, 120),
          toText(merged.status || 'aberto', 32),
          toText(merged.openedAt, 64),
          toText(merged.closedAt, 64),
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar sessão de caixa.');
    }
  });

  router.get('/pdv/movimentacoes', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const params: Array<string | number> = [];
      let whereSql = '';
      if (typeof req.query.sessionId === 'string' && req.query.sessionId.trim()) {
        whereSql = 'WHERE session_id = ?';
        params.push(req.query.sessionId.trim());
      }
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT payload FROM cash_movements ${whereSql} ORDER BY created_at_iso DESC, created_at DESC`,
        params
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar movimentações do caixa.');
    }
  });

  router.post('/pdv/movimentacoes', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'cm');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para movimentação de caixa.' });
        return;
      }
      const pool = getMysqlPool();

      const moveType = toText(rec.type, 64);
      const sourceType = toText(rec.sourceType, 32);
      const sourceId = toText(rec.sourceId, 120);
      const grossAmount = toNumber(rec.grossAmount);
      const isReceiptMove = moveType === 'recebimento_venda' || moveType === 'recebimento_os';

      if (isReceiptMove && sourceType && sourceId && !rec.cancelled) {
        const [existingRows] = await pool.execute<RowDataPacket[]>(
          'SELECT payload FROM cash_movements WHERE source_type = ? AND source_id = ? ORDER BY created_at_iso DESC LIMIT 50',
          [sourceType, sourceId]
        );
        const recTs = rec.createdAt ? new Date(String(rec.createdAt)).getTime() : Date.now();
        const recIdem = typeof rec.idempotencyKey === 'string' ? rec.idempotencyKey : '';
        const recSplitId = typeof rec.settledSplitId === 'string' ? rec.settledSplitId : '';

        for (const row of existingRows) {
          const existing = parseJsonColumn<Record<string, unknown>>(row.payload);
          if (!existing || existing.cancelled || existing.id === rec.id) continue;
          const existingIdem = typeof existing.idempotencyKey === 'string' ? existing.idempotencyKey : '';
          const existingSplitId = typeof existing.settledSplitId === 'string' ? existing.settledSplitId : '';
          const existingAmt = toNumber(existing.grossAmount);
          const existingTs = existing.createdAt ? new Date(String(existing.createdAt)).getTime() : 0;

          const sameIdem = Boolean(recIdem && existingIdem && recIdem === existingIdem);
          const sameSplit = Boolean(recSplitId && existingSplitId && recSplitId === existingSplitId);
          const sameWindow =
            existing.type === moveType &&
            Math.abs(existingAmt - grossAmount) <= 0.01 &&
            Number.isFinite(recTs) &&
            Number.isFinite(existingTs) &&
            Math.abs(recTs - existingTs) <= 15_000;

          if (sameIdem || sameSplit || sameWindow) {
            res.status(200).json(existing);
            return;
          }
        }
      }

      await pool.execute(
        `INSERT INTO cash_movements
          (id, session_id, movement_type, source_type, source_id, gross_amount, created_at_iso, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          session_id = VALUES(session_id), movement_type = VALUES(movement_type), source_type = VALUES(source_type),
          source_id = VALUES(source_id), gross_amount = VALUES(gross_amount), created_at_iso = VALUES(created_at_iso),
          payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.sessionId, 120),
          moveType,
          sourceType,
          sourceId,
          grossAmount,
          toText(rec.createdAt, 64),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao registrar movimentação de caixa.');
    }
  });

  router.put('/pdv/movimentacoes/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para movimentação de caixa.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM cash_movements WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO cash_movements
          (id, session_id, movement_type, source_type, source_id, gross_amount, created_at_iso, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          session_id = VALUES(session_id), movement_type = VALUES(movement_type), source_type = VALUES(source_type),
          source_id = VALUES(source_id), gross_amount = VALUES(gross_amount), created_at_iso = VALUES(created_at_iso),
          payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.sessionId, 120),
          toText(merged.type, 64),
          toText(merged.sourceType, 32),
          toText(merged.sourceId, 120),
          toNumber(merged.grossAmount),
          toText(merged.createdAt, 64),
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar movimentação de caixa.');
    }
  });

  router.delete('/pdv/movimentacoes/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM cash_movements WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao remover movimentação de caixa.');
    }
  });

  router.get('/pdv/recibos', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (typeof req.query.sourceType === 'string' && req.query.sourceType.trim()) {
        clauses.push('source_type = ?');
        params.push(req.query.sourceType.trim());
      }
      if (typeof req.query.sourceId === 'string' && req.query.sourceId.trim()) {
        clauses.push('source_id = ?');
        params.push(req.query.sourceId.trim());
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT payload FROM payment_receipts ${whereSql} ORDER BY created_at_iso DESC, created_at DESC`,
        params
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar recibos.');
    }
  });

  router.post('/pdv/recibos', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'rec');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para recibo.' });
        return;
      }
      const pool = getMysqlPool();

      const sourceType = toText(rec.sourceType, 32);
      const sourceId = toText(rec.sourceId, 120);
      const amountPaid = toNumber(rec.amountPaidNow);
      const orderTotal = toNumber(rec.orderTotal);

      if (sourceType && sourceId && !rec.cancelled) {
        const [existingRows] = await pool.execute<RowDataPacket[]>(
          'SELECT payload FROM payment_receipts WHERE source_type = ? AND source_id = ? ORDER BY created_at_iso DESC LIMIT 50',
          [sourceType, sourceId]
        );
        const recTs = rec.createdAt ? new Date(String(rec.createdAt)).getTime() : Date.now();
        const recMoveId = typeof rec.cashMovementId === 'string' ? rec.cashMovementId : '';
        const recIdem = typeof rec.idempotencyKey === 'string' ? rec.idempotencyKey : '';
        const recSplitId = typeof rec.settledSplitId === 'string' ? rec.settledSplitId : '';

        let existingActivePaidSum = 0;
        let latestActive: Record<string, unknown> | null = null;

        for (const row of existingRows) {
          const existing = parseJsonColumn<Record<string, unknown>>(row.payload);
          if (!existing || existing.cancelled || existing.id === rec.id) continue;
          if (!latestActive) latestActive = existing;
          const existingAmt = toNumber(existing.amountPaidNow);
          existingActivePaidSum += existingAmt;

          const existingMoveId = typeof existing.cashMovementId === 'string' ? existing.cashMovementId : '';
          const existingIdem = typeof existing.idempotencyKey === 'string' ? existing.idempotencyKey : '';
          const existingSplitId = typeof existing.settledSplitId === 'string' ? existing.settledSplitId : '';
          const existingTs = existing.createdAt ? new Date(String(existing.createdAt)).getTime() : 0;

          const sameMove = Boolean(recMoveId && existingMoveId && recMoveId === existingMoveId);
          const sameIdem = Boolean(recIdem && existingIdem && recIdem === existingIdem);
          const sameSplit = Boolean(recSplitId && existingSplitId && recSplitId === existingSplitId);
          const sameWindow =
            Math.abs(existingAmt - amountPaid) <= 0.01 &&
            Number.isFinite(recTs) &&
            Number.isFinite(existingTs) &&
            Math.abs(recTs - existingTs) <= 15_000;

          if (sameMove || sameIdem || sameSplit || sameWindow) {
            res.status(200).json(existing);
            return;
          }
        }

        // Impede emissão de recibo duplicado se a OS/Venda já estiver 100% coberta por recibos ativos
        if (orderTotal > 0.009 && existingActivePaidSum >= orderTotal - 0.01 && latestActive) {
          res.status(200).json(latestActive);
          return;
        }
      }

      // Garante numeração sequencial única de recibo mesmo em requisições simultâneas de múltiplos dispositivos
      let finalReceiptNumber = toText(rec.receiptNumber, 64);
      if (finalReceiptNumber) {
        const [numCollision] = await pool.execute<RowDataPacket[]>(
          'SELECT id FROM payment_receipts WHERE receipt_number = ? AND id <> ? LIMIT 1',
          [finalReceiptNumber, rec.id]
        );
        if (numCollision.length > 0) {
          const year = new Date().getFullYear();
          const prefix = `REC-${year}-`;
          const [allNums] = await pool.execute<RowDataPacket[]>(
            'SELECT receipt_number FROM payment_receipts WHERE receipt_number LIKE ?',
            [`${prefix}%`]
          );
          let maxSeq = 0;
          for (const row of allNums) {
            const num = parseInt(String(row.receipt_number || '').replace(prefix, ''), 10);
            if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
          }
          finalReceiptNumber = `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
          rec.receiptNumber = finalReceiptNumber;
        }
      }

      await pool.execute(
        `INSERT INTO payment_receipts
          (id, receipt_number, source_type, source_id, client_id, amount_paid, created_at_iso, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          receipt_number = VALUES(receipt_number), source_type = VALUES(source_type), source_id = VALUES(source_id),
          client_id = VALUES(client_id), amount_paid = VALUES(amount_paid), created_at_iso = VALUES(created_at_iso),
          payload = VALUES(payload)`,
        [
          rec.id,
          finalReceiptNumber,
          sourceType,
          sourceId,
          toText(rec.clientId, 120),
          amountPaid,
          toText(rec.createdAt, 64),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao salvar recibo.');
    }
  });

  router.put('/pdv/recibos/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para recibo.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM payment_receipts WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO payment_receipts
          (id, receipt_number, source_type, source_id, client_id, amount_paid, created_at_iso, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          receipt_number = VALUES(receipt_number), source_type = VALUES(source_type), source_id = VALUES(source_id),
          client_id = VALUES(client_id), amount_paid = VALUES(amount_paid), created_at_iso = VALUES(created_at_iso),
          payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.receiptNumber, 64),
          toText(merged.sourceType, 32),
          toText(merged.sourceId, 120),
          toText(merged.clientId, 120),
          toNumber(merged.amountPaidNow),
          toText(merged.createdAt, 64),
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar recibo.');
    }
  });

  router.delete('/pdv/recibos/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM payment_receipts WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir recibo.');
    }
  });

  // =========================================================================
  // 4. CLIENTES (/api/clientes)
  // =========================================================================
  router.get('/clientes', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const params: Array<string | number> = [];
      let whereSql = '';
      if (typeof req.query.search === 'string' && req.query.search.trim()) {
        whereSql = 'WHERE name LIKE ? OR document LIKE ? OR phone LIKE ? OR email LIKE ?';
        const q = `%${req.query.search.trim()}%`;
        params.push(q, q, q, q);
      }
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT payload FROM clients ${whereSql} ORDER BY created_at DESC`,
        params
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar clientes.');
    }
  });

  router.get('/clientes/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM clients WHERE id = ? LIMIT 1',
        [req.params.id]
      );
      if (rows.length === 0) {
        res.status(404).json({ message: 'Cliente não encontrado.' });
        return;
      }
      res.json(parseJsonColumn(rows[0].payload));
    } catch (err) {
      handleDbError(res, err, 'Erro ao buscar cliente.');
    }
  });

  router.post('/clientes', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'cli');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para cliente.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO clients (id, name, document, phone, email, customer_type, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          name = VALUES(name), document = VALUES(document), phone = VALUES(phone),
          email = VALUES(email), customer_type = VALUES(customer_type), payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.name, 255),
          toText(rec.document, 64),
          toText(rec.phone, 64),
          toText(rec.email, 255),
          toText(rec.customerType || 'varejo', 32),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao salvar cliente.');
    }
  });

  router.post('/clientes/lote', async (req: Request, res: Response) => {
    const rawClients = Array.isArray(req.body?.clients)
      ? (req.body.clients as unknown[])
      : Array.isArray(req.body)
      ? (req.body as unknown[])
      : null;
    const mode = req.body?.mode === 'replace' ? 'replace' : 'append';

    if (!rawClients || rawClients.length === 0) {
      res.status(400).json({ message: 'Nenhum cliente válido informado para importação em lote.' });
      return;
    }
    if (rawClients.length > 2000) {
      res.status(400).json({ message: 'Limite de 2.000 clientes por lote. Divida a planilha em lotes menores.' });
      return;
    }

    const pool = getMysqlPool();
    let conn: Awaited<ReturnType<typeof pool.getConnection>> | null = null;
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();

      if (mode === 'replace') {
        await conn.execute('DELETE FROM clients');
      }

      const savedRecords: EntityRecord[] = [];
      for (const item of rawClients) {
        const rec = ensureRecordObject(item, 'cli');
        if (!rec || !toText(rec.name, 255).trim()) continue;
        await conn.execute(
          `INSERT INTO clients (id, name, document, phone, email, customer_type, payload)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            name = VALUES(name), document = VALUES(document), phone = VALUES(phone),
            email = VALUES(email), customer_type = VALUES(customer_type), payload = VALUES(payload)`,
          [
            rec.id,
            toText(rec.name, 255),
            toText(rec.document, 64),
            toText(rec.phone, 64),
            toText(rec.email, 255),
            toText(rec.customerType || 'varejo', 32),
            JSON.stringify(rec)
          ]
        );
        savedRecords.push(rec);
      }

      await conn.commit();
      res.status(201).json({
        importedCount: savedRecords.length,
        clients: savedRecords
      });
    } catch (err) {
      if (conn) {
        try {
          await conn.rollback();
        } catch {}
      }
      handleDbError(res, err, 'Erro ao importar lote de clientes no MySQL.');
    } finally {
      if (conn) {
        conn.release();
      }
    }
  });

  router.put('/clientes/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para cliente.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM clients WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO clients (id, name, document, phone, email, customer_type, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          name = VALUES(name), document = VALUES(document), phone = VALUES(phone),
          email = VALUES(email), customer_type = VALUES(customer_type), payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.name, 255),
          toText(merged.document, 64),
          toText(merged.phone, 64),
          toText(merged.email, 255),
          toText(merged.customerType || 'varejo', 32),
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar cliente.');
    }
  });

  router.delete('/clientes/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM clients WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir cliente.');
    }
  });

  // =========================================================================
  // 5. ESTOQUE (/api/estoque/produtos e /api/estoque/movimentacoes)
  // =========================================================================
  router.get('/estoque/produtos', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (typeof req.query.search === 'string' && req.query.search.trim()) {
        clauses.push('(name LIKE ? OR code LIKE ? OR barcode LIKE ?)');
        const q = `%${req.query.search.trim()}%`;
        params.push(q, q, q);
      }
      if (typeof req.query.category === 'string' && req.query.category.trim()) {
        clauses.push('category = ?');
        params.push(req.query.category.trim());
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT payload FROM products ${whereSql} ORDER BY created_at DESC`,
        params
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar produtos do estoque.');
    }
  });

  router.get('/estoque/produtos/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM products WHERE id = ? LIMIT 1',
        [req.params.id]
      );
      if (rows.length === 0) {
        res.status(404).json({ message: 'Produto não encontrado.' });
        return;
      }
      res.json(parseJsonColumn(rows[0].payload));
    } catch (err) {
      handleDbError(res, err, 'Erro ao buscar produto.');
    }
  });

  router.post('/estoque/produtos', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'prod');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para produto.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO products
          (id, code, barcode, name, category, current_stock, cost_price, retail_price, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          code = VALUES(code), barcode = VALUES(barcode), name = VALUES(name), category = VALUES(category),
          current_stock = VALUES(current_stock), cost_price = VALUES(cost_price), retail_price = VALUES(retail_price),
          payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.code || rec.sku, 120),
          toText(rec.barcode, 120),
          toText(rec.name, 255),
          toText(rec.category, 120),
          toNumber(rec.currentStock),
          toNumber(rec.costPrice),
          toNumber(rec.retailPrice),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao cadastrar produto.');
    }
  });

  router.post('/estoque/produtos/lote', async (req: Request, res: Response) => {
    const rawProducts = Array.isArray(req.body?.products)
      ? (req.body.products as unknown[])
      : Array.isArray(req.body)
      ? (req.body as unknown[])
      : null;
    const mode = req.body?.mode === 'replace' ? 'replace' : 'append';

    if (!rawProducts || rawProducts.length === 0) {
      res.status(400).json({ message: 'Nenhum produto válido informado para importação em lote.' });
      return;
    }
    if (rawProducts.length > 2000) {
      res.status(400).json({ message: 'Limite de 2.000 produtos por lote. Divida o arquivo em lotes menores.' });
      return;
    }

    const pool = getMysqlPool();
    let conn: Awaited<ReturnType<typeof pool.getConnection>> | null = null;
    try {
      conn = await pool.getConnection();
      await conn.beginTransaction();

      if (mode === 'replace') {
        await conn.execute('DELETE FROM products');
      }

      const savedRecords: EntityRecord[] = [];
      for (const item of rawProducts) {
        const rec = ensureRecordObject(item, 'prod');
        if (!rec || !toText(rec.name, 255).trim()) continue;
        await conn.execute(
          `INSERT INTO products
            (id, code, barcode, name, category, current_stock, cost_price, retail_price, payload)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
            code = VALUES(code), barcode = VALUES(barcode), name = VALUES(name), category = VALUES(category),
            current_stock = VALUES(current_stock), cost_price = VALUES(cost_price), retail_price = VALUES(retail_price),
            payload = VALUES(payload)`,
          [
            rec.id,
            toText(rec.code || rec.sku, 120),
            toText(rec.barcode, 120),
            toText(rec.name, 255),
            toText(rec.category, 120),
            toNumber(rec.currentStock),
            toNumber(rec.costPrice),
            toNumber(rec.retailPrice),
            JSON.stringify(rec)
          ]
        );
        savedRecords.push(rec);
      }

      await conn.commit();
      res.status(201).json({
        importedCount: savedRecords.length,
        products: savedRecords
      });
    } catch (err) {
      if (conn) {
        try {
          await conn.rollback();
        } catch {}
      }
      handleDbError(res, err, 'Erro ao importar lote de produtos no MySQL.');
    } finally {
      if (conn) {
        conn.release();
      }
    }
  });

  router.put('/estoque/produtos/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para produto.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM products WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO products
          (id, code, barcode, name, category, current_stock, cost_price, retail_price, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          code = VALUES(code), barcode = VALUES(barcode), name = VALUES(name), category = VALUES(category),
          current_stock = VALUES(current_stock), cost_price = VALUES(cost_price), retail_price = VALUES(retail_price),
          payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.code || merged.sku, 120),
          toText(merged.barcode, 120),
          toText(merged.name, 255),
          toText(merged.category, 120),
          toNumber(merged.currentStock),
          toNumber(merged.costPrice),
          toNumber(merged.retailPrice),
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar produto.');
    }
  });

  router.delete('/estoque/produtos/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM products WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir produto.');
    }
  });

  router.get('/estoque/movimentacoes', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const params: Array<string | number> = [];
      let whereSql = '';
      if (typeof req.query.productId === 'string' && req.query.productId.trim()) {
        whereSql = 'WHERE product_id = ?';
        params.push(req.query.productId.trim());
      }
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT payload FROM stock_movements ${whereSql} ORDER BY date_ref DESC, created_at DESC`,
        params
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar movimentações de estoque.');
    }
  });

  router.post('/estoque/movimentacoes', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'sm');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para movimentação de estoque.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO stock_movements
          (id, product_id, product_name, movement_type, quantity, date_ref, reference_doc, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          product_id = VALUES(product_id), product_name = VALUES(product_name), movement_type = VALUES(movement_type),
          quantity = VALUES(quantity), date_ref = VALUES(date_ref), reference_doc = VALUES(reference_doc),
          payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.productId, 120),
          toText(rec.productName, 255),
          toText(rec.type, 64),
          toNumber(rec.quantity),
          toText(rec.date, 32),
          toText(rec.referenceDoc, 120),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao registrar movimentação de estoque.');
    }
  });

  // =========================================================================
  // 6. FINANCEIRO (/api/financeiro/despesas)
  // =========================================================================
  router.get('/financeiro/despesas', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const clauses: string[] = [];
      const params: Array<string | number> = [];

      if (typeof req.query.monthYear === 'string' && req.query.monthYear.trim()) {
        clauses.push('(date_ref LIKE ? OR due_date LIKE ?)');
        const prefix = `${req.query.monthYear.trim()}%`;
        params.push(prefix, prefix);
      }
      if (req.query.isPaid === 'true' || req.query.isPaid === 'false') {
        clauses.push('is_paid = ?');
        params.push(req.query.isPaid === 'true' ? 1 : 0);
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const [rows] = await pool.execute<RowDataPacket[]>(
        `SELECT payload FROM general_expenses ${whereSql} ORDER BY date_ref DESC, created_at DESC`,
        params
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar despesas financeiras.');
    }
  });

  router.get('/financeiro/despesas/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM general_expenses WHERE id = ? LIMIT 1',
        [req.params.id]
      );
      if (rows.length === 0) {
        res.status(404).json({ message: 'Despesa não encontrada.' });
        return;
      }
      res.json(parseJsonColumn(rows[0].payload));
    } catch (err) {
      handleDbError(res, err, 'Erro ao buscar despesa.');
    }
  });

  router.post('/financeiro/despesas', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'ge');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para despesa.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO general_expenses
          (id, description, category, cost, date_ref, due_date, is_paid, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          description = VALUES(description), category = VALUES(category), cost = VALUES(cost),
          date_ref = VALUES(date_ref), due_date = VALUES(due_date), is_paid = VALUES(is_paid),
          payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.description, 255),
          toText(rec.category, 120),
          toNumber(rec.cost),
          toText(rec.date, 32),
          toText(rec.dueDate, 32),
          rec.isPaid ? 1 : 0,
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao salvar despesa.');
    }
  });

  router.put('/financeiro/despesas/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para despesa.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM general_expenses WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO general_expenses
          (id, description, category, cost, date_ref, due_date, is_paid, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          description = VALUES(description), category = VALUES(category), cost = VALUES(cost),
          date_ref = VALUES(date_ref), due_date = VALUES(due_date), is_paid = VALUES(is_paid),
          payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.description, 255),
          toText(merged.category, 120),
          toNumber(merged.cost),
          toText(merged.date, 32),
          toText(merged.dueDate, 32),
          merged.isPaid ? 1 : 0,
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar despesa.');
    }
  });

  router.delete('/financeiro/despesas/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM general_expenses WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir despesa.');
    }
  });

  // =========================================================================
  // 7. FUNCIONÁRIOS (/api/funcionarios)
  // =========================================================================
  router.get('/funcionarios', async (_req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM employees ORDER BY name ASC'
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar funcionários.');
    }
  });

  router.get('/funcionarios/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM employees WHERE id = ? LIMIT 1',
        [req.params.id]
      );
      if (rows.length === 0) {
        res.status(404).json({ message: 'Funcionário não encontrado.' });
        return;
      }
      res.json(parseJsonColumn(rows[0].payload));
    } catch (err) {
      handleDbError(res, err, 'Erro ao buscar funcionário.');
    }
  });

  router.post('/funcionarios', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'emp');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para funcionário.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO employees (id, name, role, email, active, payload)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          name = VALUES(name), role = VALUES(role), email = VALUES(email),
          active = VALUES(active), payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.name, 255),
          toText(rec.role, 120),
          toText(rec.email, 255),
          rec.active === false ? 0 : 1,
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao cadastrar funcionário.');
    }
  });

  router.put('/funcionarios/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para funcionário.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM employees WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO employees (id, name, role, email, active, payload)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          name = VALUES(name), role = VALUES(role), email = VALUES(email),
          active = VALUES(active), payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.name, 255),
          toText(merged.role, 120),
          toText(merged.email, 255),
          merged.active === false ? 0 : 1,
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar funcionário.');
    }
  });

  router.delete('/funcionarios/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM employees WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir funcionário.');
    }
  });

  // =========================================================================
  // 8. FORNECEDORES (/api/fornecedores)
  // =========================================================================
  router.get('/fornecedores', async (_req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM suppliers ORDER BY name ASC'
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar fornecedores.');
    }
  });

  router.post('/fornecedores', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'sup');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para fornecedor.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO suppliers (id, name, document, phone, email, payload)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          name = VALUES(name), document = VALUES(document), phone = VALUES(phone),
          email = VALUES(email), payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.name, 255),
          toText(rec.cnpj || rec.document, 64),
          toText(rec.phone, 64),
          toText(rec.email, 255),
          JSON.stringify(rec)
        ]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao salvar fornecedor.');
    }
  });

  router.put('/fornecedores/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para fornecedor.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM suppliers WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO suppliers (id, name, document, phone, email, payload)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          name = VALUES(name), document = VALUES(document), phone = VALUES(phone),
          email = VALUES(email), payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.name, 255),
          toText(merged.cnpj || merged.document, 64),
          toText(merged.phone, 64),
          toText(merged.email, 255),
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar fornecedor.');
    }
  });

  router.delete('/fornecedores/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM suppliers WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir fornecedor.');
    }
  });

  // =========================================================================
  // 9. FROTA (/api/frota/veiculos e /api/frota/manutencoes)
  // =========================================================================
  router.get('/frota/veiculos', async (_req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM vehicles ORDER BY created_at DESC'
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar veículos.');
    }
  });

  router.post('/frota/veiculos', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'veh');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para veículo.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO vehicles (id, plate, model, payload)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE plate = VALUES(plate), model = VALUES(model), payload = VALUES(payload)`,
        [rec.id, toText(rec.plate, 32), toText(rec.model, 120), JSON.stringify(rec)]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao cadastrar veículo.');
    }
  });

  router.put('/frota/veiculos/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para veículo.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM vehicles WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO vehicles (id, plate, model, payload)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE plate = VALUES(plate), model = VALUES(model), payload = VALUES(payload)`,
        [merged.id, toText(merged.plate, 32), toText(merged.model, 120), JSON.stringify(merged)]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar veículo.');
    }
  });

  router.delete('/frota/veiculos/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM vehicles WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir veículo.');
    }
  });

  router.get('/frota/manutencoes', async (_req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM vehicle_maintenances ORDER BY date_ref DESC, created_at DESC'
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar manutenções de frota.');
    }
  });

  router.post('/frota/manutencoes', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'vm');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para manutenção de veículo.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO vehicle_maintenances (id, vehicle_id, date_ref, cost, payload)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          vehicle_id = VALUES(vehicle_id), date_ref = VALUES(date_ref), cost = VALUES(cost), payload = VALUES(payload)`,
        [rec.id, toText(rec.vehicleId, 120), toText(rec.date, 32), toNumber(rec.cost), JSON.stringify(rec)]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao salvar manutenção de veículo.');
    }
  });

  router.delete('/frota/manutencoes/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM vehicle_maintenances WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir manutenção de veículo.');
    }
  });

  // =========================================================================
  // 10. AGENDAMENTOS (/api/agendamentos)
  // =========================================================================
  router.get('/agendamentos', async (_req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM appointments ORDER BY start_date DESC, created_at DESC'
      );
      res.json(rows.map((r) => parseJsonColumn(r.payload)));
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar agendamentos.');
    }
  });

  router.post('/agendamentos', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'apt');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para agendamento.' });
        return;
      }
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO appointments (id, title, start_date, status, payload)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          title = VALUES(title), start_date = VALUES(start_date), status = VALUES(status), payload = VALUES(payload)`,
        [rec.id, toText(rec.title, 255), toText(rec.startDate, 32), toText(rec.status, 64), JSON.stringify(rec)]
      );
      res.status(201).json(rec);
    } catch (err) {
      handleDbError(res, err, 'Erro ao criar agendamento.');
    }
  });

  router.put('/agendamentos/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para agendamento.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM appointments WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const merged: EntityRecord = { ...existing, ...(req.body as Record<string, unknown>), id };

      await pool.execute(
        `INSERT INTO appointments (id, title, start_date, status, payload)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          title = VALUES(title), start_date = VALUES(start_date), status = VALUES(status), payload = VALUES(payload)`,
        [merged.id, toText(merged.title, 255), toText(merged.startDate, 32), toText(merged.status, 64), JSON.stringify(merged)]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar agendamento.');
    }
  });

  router.delete('/agendamentos/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM appointments WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir agendamento.');
    }
  });

  // =========================================================================
  // 11. USUÁRIOS DO SISTEMA (/api/usuarios — senhas sempre com hash scrypt)
  // =========================================================================
  router.get('/usuarios', async (_req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        'SELECT payload FROM auth_users ORDER BY created_at ASC'
      );
      const safeUsers = rows.map((r) => {
        const obj = parseJsonColumn<Record<string, unknown>>(r.payload);
        delete obj.password;
        return obj;
      });
      res.json(safeUsers);
    } catch (err) {
      handleDbError(res, err, 'Erro ao listar usuários.');
    }
  });

  router.post('/usuarios', async (req: Request, res: Response) => {
    try {
      const rec = ensureRecordObject(req.body, 'usr');
      if (!rec) {
        res.status(400).json({ message: 'Payload inválido para usuário.' });
        return;
      }
      const rawPassword = typeof rec.password === 'string' ? rec.password.trim() : '';
      const passwordHash = rawPassword ? hashPasswordScrypt(rawPassword) : '';
      const safePayload = { ...rec };
      delete safePayload.password;

      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO auth_users (id, username, email, name, role, active, password_hash, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          username = VALUES(username), email = VALUES(email), name = VALUES(name),
          role = VALUES(role), active = VALUES(active),
          password_hash = IF(VALUES(password_hash) <> '', VALUES(password_hash), password_hash),
          payload = VALUES(payload)`,
        [
          rec.id,
          toText(rec.username, 120),
          toText(rec.email, 255),
          toText(rec.name, 255),
          toText(rec.role || 'colaborador', 32),
          rec.active === false ? 0 : 1,
          passwordHash,
          JSON.stringify(safePayload)
        ]
      );
      res.status(201).json(safePayload);
    } catch (err) {
      handleDbError(res, err, 'Erro ao cadastrar usuário.');
    }
  });

  router.put('/usuarios/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Payload inválido para usuário.' });
        return;
      }
      const pool = getMysqlPool();
      const [existingRows] = await pool.execute<RowDataPacket[]>(
        'SELECT password_hash, payload FROM auth_users WHERE id = ? LIMIT 1',
        [id]
      );
      const existing = existingRows.length > 0 ? parseJsonColumn<Record<string, unknown>>(existingRows[0].payload) : {};
      const existingHash = existingRows.length > 0 ? String(existingRows[0].password_hash || '') : '';

      const updates = { ...(req.body as Record<string, unknown>) };
      const rawPassword = typeof updates.password === 'string' ? updates.password.trim() : '';
      const nextHash = rawPassword ? hashPasswordScrypt(rawPassword) : existingHash;
      delete updates.password;

      const merged: EntityRecord = { ...existing, ...updates, id };
      await pool.execute(
        `INSERT INTO auth_users (id, username, email, name, role, active, password_hash, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
          username = VALUES(username), email = VALUES(email), name = VALUES(name),
          role = VALUES(role), active = VALUES(active), password_hash = VALUES(password_hash),
          payload = VALUES(payload)`,
        [
          merged.id,
          toText(merged.username, 120),
          toText(merged.email, 255),
          toText(merged.name, 255),
          toText(merged.role || 'colaborador', 32),
          merged.active === false ? 0 : 1,
          nextHash,
          JSON.stringify(merged)
        ]
      );
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao atualizar usuário.');
    }
  });

  router.delete('/usuarios/:id', async (req: Request, res: Response) => {
    try {
      const pool = getMysqlPool();
      await pool.execute('DELETE FROM auth_users WHERE id = ?', [req.params.id]);
      res.status(204).end();
    } catch (err) {
      handleDbError(res, err, 'Erro ao excluir usuário.');
    }
  });

  // =========================================================================
  // 12. CONFIGURAÇÕES DA EMPRESA & ESTADO COMPLETO DO ERP (/api/configuracoes, /api/estado/:key)
  // =========================================================================
  router.get('/configuracoes/empresa', async (_req: Request, res: Response) => {
    try {
      const saved = await getStateValue<Record<string, unknown>>('company_settings');
      res.json(saved || {});
    } catch (err) {
      handleDbError(res, err, 'Erro ao carregar configurações da empresa.');
    }
  });

  router.put('/configuracoes/empresa', async (req: Request, res: Response) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ message: 'Configurações inválidas.' });
        return;
      }
      const existing = (await getStateValue<Record<string, unknown>>('company_settings')) || {};
      const merged = { ...existing, ...(req.body as Record<string, unknown>) };
      await setStateValue('company_settings', merged);
      res.json(merged);
    } catch (err) {
      handleDbError(res, err, 'Erro ao salvar configurações da empresa.');
    }
  });

  router.get('/estado/:key', async (req: Request, res: Response) => {
    try {
      const key = String(req.params.key || '').trim();
      if (!ALLOWED_STATE_KEYS.has(key)) {
        res.status(400).json({ message: 'Chave de estado não permitida.' });
        return;
      }
      const saved = await getStateValue<unknown>(key);
      res.json({ key, data: saved });
    } catch (err) {
      handleDbError(res, err, 'Erro ao carregar dados de configuração.');
    }
  });

  router.put('/estado/:key', async (req: Request, res: Response) => {
    try {
      const key = String(req.params.key || '').trim();
      if (!ALLOWED_STATE_KEYS.has(key)) {
        res.status(400).json({ message: 'Chave de estado não permitida.' });
        return;
      }
      const payload = req.body && typeof req.body === 'object' && 'data' in req.body
        ? (req.body as { data: unknown }).data
        : req.body;
      await setStateValue(key, payload ?? null);
      res.json({ key, ok: true });
    } catch (err) {
      handleDbError(res, err, 'Erro ao persistir dados de configuração.');
    }
  });

  return router;
}
