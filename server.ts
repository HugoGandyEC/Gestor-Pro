import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeMysqlPool, ensureMysqlSchema, isMysqlConfigured, pingMysql } from './server/db.ts';
import { createMysqlApiRouter, requireApiAuth } from './server/routes.ts';
import { createAiRouter, createWhatsAppWebhookRouter } from './server/aiRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Carrega o .env sempre da raiz do projeto (mesmo se PM2/aaPanel iniciar de outro diretório)
dotenv.config({ path: path.resolve(__dirname, '.env') });

const distDir = path.resolve(__dirname, 'dist');
const distIndexPath = path.join(distDir, 'index.html');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isDev = process.env.NODE_ENV === 'development';
const useProductionAssets = !isDev && fs.existsSync(distIndexPath);

async function startServer() {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '15mb' }));

  // Cabeçalhos básicos de segurança compatíveis com execução em iframe e PWA
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(self)');
    next();
  });

  // Endpoint de saúde para monitoramento em produção (VPS, Nginx, PM2, Docker, Cloud Run)
  app.get('/api/health', async (_req: Request, res: Response) => {
    const configured = isMysqlConfigured();
    const connected = configured ? await pingMysql() : false;
    res.status(200).json({
      status: 'ok',
      mode: useProductionAssets ? 'production' : 'development',
      database: {
        driver: 'mysql',
        configured,
        connected
      },
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString()
    });
  });

  // Rotas de Inteligência Artificial (Gemini Server-Side) e Webhook WhatsApp (funcionam com ou sem MySQL)
  app.use('/api/ai', createAiRouter(requireApiAuth));
  app.use('/api/whatsapp', createWhatsAppWebhookRouter());

  // API REST oficial persistida no MySQL local
  app.use('/api', createMysqlApiRouter());

  // Qualquer rota /api/* inexistente retorna JSON 404 em vez de HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      message: 'Endpoint de API não encontrado neste servidor.'
    });
  });

  if (useProductionAssets) {
    // Assets com hash imutáveis (JS/CSS/fontes) em cache de longo prazo
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        dotfiles: 'ignore',
        immutable: true,
        maxAge: '1y'
      })
    );

    // Demais arquivos estáticos de dist/ (favicon, etc.)
    app.use(
      express.static(distDir, {
        dotfiles: 'ignore',
        index: false,
        maxAge: '1h'
      })
    );

    // Fallback SPA para todas as rotas do front-end com no-cache no index.html
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(distIndexPath);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  }

  // Tratamento global de erros sem vazar detalhes internos em produção
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    if (!useProductionAssets) {
      console.error('[server error]', err);
    }
    res.status(status).json({
      message: status >= 500 ? 'Erro interno no servidor.' : 'Requisição inválida.'
    });
  });

  const server = app.listen(PORT, HOST, () => {
    const modeLabel = useProductionAssets ? 'PRODUÇÃO (dist/)' : 'DESENVOLVIMENTO (Vite)';
    const dbLabel = isMysqlConfigured() ? 'MySQL Local configurado' : 'MySQL não configurado no .env';
    console.log(`[FIRE GESTÃO] Servidor ativo em http://${HOST}:${PORT} — Modo: ${modeLabel} — Banco: ${dbLabel}`);

    if (isMysqlConfigured()) {
      void ensureMysqlSchema()
        .then(() => {
          console.log('[FIRE GESTÃO][MySQL] Conexão ativa e todas as 16 tabelas verificadas com sucesso.');
        })
        .catch((err: unknown) => {
          const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : 'UNKNOWN';
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`[FIRE GESTÃO][MySQL] Falha na conexão inicial (${code}): ${msg}`);
        });
    }
  });

  const shutdown = (signal: string) => {
    console.log(`[FIRE GESTÃO] Encerrando servidor (${signal})...`);
    server.close(async () => {
      try {
        await closeMysqlPool();
      } catch {}
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[FIRE GESTÃO] Falha ao iniciar servidor:', err);
  process.exit(1);
});
