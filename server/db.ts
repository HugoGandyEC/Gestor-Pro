import mysql, { type Pool, type RowDataPacket, type ResultSetHeader } from 'mysql2/promise';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let poolInstance: Pool | null = null;
let schemaInitPromise: Promise<void> | null = null;
let schemaInitialized = false;

interface MysqlResolvedConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

function resolveMysqlConfig(): MysqlResolvedConfig | null {
  const urlRaw = (process.env.MYSQL_URL || process.env.DATABASE_URL || '').trim();
  if (urlRaw && /^mysql2?:\/\//i.test(urlRaw)) {
    try {
      const parsed = new URL(urlRaw);
      const database = parsed.pathname.replace(/^\/+/, '').trim();
      const user = decodeURIComponent(parsed.username || '').trim();
      if (database && user) {
        return {
          host: parsed.hostname || '127.0.0.1',
          port: Number(parsed.port) || 3306,
          user,
          password: decodeURIComponent(parsed.password || ''),
          database
        };
      }
    } catch {
      // Fallback para variáveis individuais
    }
  }

  const database = (
    process.env.MYSQL_DATABASE ||
    process.env.DB_DATABASE ||
    process.env.DB_NAME ||
    ''
  ).trim();
  const user = (
    process.env.MYSQL_USER ||
    process.env.DB_USER ||
    process.env.DB_USERNAME ||
    ''
  ).trim();

  if (!database || !user) return null;

  return {
    host: (process.env.MYSQL_HOST || process.env.DB_HOST || '127.0.0.1').trim(),
    port: Number(process.env.MYSQL_PORT || process.env.DB_PORT) || 3306,
    user,
    password: process.env.MYSQL_PASSWORD ?? process.env.DB_PASSWORD ?? process.env.DB_PASS ?? '',
    database
  };
}

export function isMysqlConfigured(): boolean {
  return resolveMysqlConfig() !== null;
}

export function getMysqlPool(): Pool {
  const cfg = resolveMysqlConfig();
  if (!cfg) {
    throw new Error('MYSQL_NOT_CONFIGURED');
  }
  if (!poolInstance) {
    poolInstance = mysql.createPool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: 10,
      maxIdle: 5,
      idleTimeout: 60000,
      queueLimit: 0,
      charset: 'utf8mb4'
    });
  }
  return poolInstance;
}

export async function closeMysqlPool(): Promise<void> {
  if (poolInstance) {
    const active = poolInstance;
    poolInstance = null;
    schemaInitialized = false;
    schemaInitPromise = null;
    await active.end();
  }
}

export function hashPasswordScrypt(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordScrypt(plain: string, storedHash: string): boolean {
  if (!storedHash) return true;
  if (!storedHash.startsWith('scrypt$')) {
    const a = Buffer.from(plain, 'utf8');
    const b = Buffer.from(storedHash, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, keyHex] = parts;
  const derived = crypto.scryptSync(plain, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  return derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
}

export async function ensureMysqlSchema(): Promise<void> {
  if (!isMysqlConfigured()) {
    throw new Error('MYSQL_NOT_CONFIGURED');
  }
  if (schemaInitialized) return;
  if (schemaInitPromise) return schemaInitPromise;

  schemaInitPromise = (async () => {
    const pool = getMysqlPool();
    const schemaPath = path.resolve(__dirname, '..', 'database', 'schema.sql');
    const rawSql = fs.readFileSync(schemaPath, 'utf8');

    const statements = rawSql
      .split(/;\s*(?:\r?\n|$)/)
      .map((s) => s.replace(/--.*$/gm, '').trim())
      .filter((s) => s.length > 0);

    for (const stmt of statements) {
      await pool.query(stmt);
    }

    // Garante o usuário administrador inicial caso a tabela auth_users esteja vazia
    const [rows] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM auth_users');
    const total = Number(rows[0]?.total || 0);
    if (total === 0) {
      const defaultAdmin = {
        id: 'usr-admin',
        username: 'admin',
        name: 'Administrador',
        email: 'admin@firegestao.com.br',
        active: true,
        role: 'admin',
        roleBadge: 'Administrador Geral'
      };
      await pool.execute(
        'INSERT IGNORE INTO auth_users (id, username, email, name, role, active, password_hash, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          defaultAdmin.id,
          defaultAdmin.username,
          defaultAdmin.email,
          defaultAdmin.name,
          defaultAdmin.role,
          1,
          '',
          JSON.stringify(defaultAdmin)
        ]
      );
    }

    schemaInitialized = true;
  })().catch((err) => {
    schemaInitPromise = null;
    throw err;
  });

  return schemaInitPromise;
}

export function parseJsonColumn<T>(raw: unknown): T {
  if (typeof raw === 'string') {
    return JSON.parse(raw) as T;
  }
  return raw as T;
}

export function toNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function toText(val: unknown, maxLen = 255): string {
  if (val === null || val === undefined) return '';
  return String(val).slice(0, maxLen);
}

export async function pingMysql(): Promise<boolean> {
  if (!isMysqlConfigured()) return false;
  try {
    const pool = getMysqlPool();
    await pool.query('SELECT 1');
    return true;
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : 'UNKNOWN';
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[FIRE GESTÃO][MySQL] Ping falhou (${code}): ${msg}`);
    return false;
  }
}

export async function getStateValue<T>(key: string): Promise<T | null> {
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT payload FROM app_state_store WHERE state_key = ? LIMIT 1',
    [key]
  );
  if (rows.length === 0) return null;
  return parseJsonColumn<T>(rows[0].payload);
}

export async function setStateValue(key: string, payload: unknown): Promise<void> {
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute<ResultSetHeader>(
    'INSERT INTO app_state_store (state_key, payload) VALUES (?, ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload)',
    [key, JSON.stringify(payload)]
  );
}
