import { Router, type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import {
  GEMINI_AUDIO_MODEL,
  GEMINI_TEXT_MODEL,
  diagnoseServiceOrderWithAi,
  improveTextWithAi,
  isGeminiConfigured,
  normalizeAiError,
  routeIntentWithAi,
  suggestReplyWithAi,
  transcribeAudioWithAi,
  type TextImprovementTone
} from './ai.ts';
import { ensureMysqlSchema, getStateValue, isMysqlConfigured, setStateValue } from './db.ts';

type AuthMiddleware = (req: Request, res: Response, next: NextFunction) => void;

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
  'audio/flac'
]);

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function createAiRouter(requireApiAuth: AuthMiddleware): Router {
  const router = Router();

  router.use((req: Request, res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV !== 'production' && req.headers['x-requested-with'] === 'XMLHttpRequest') {
      next();
      return;
    }
    requireApiAuth(req, res, next);
  });

  // Status seguro do motor de IA (nunca expõe a chave)
  router.get('/status', (_req: Request, res: Response) => {
    res.json({
      configured: isGeminiConfigured(),
      provider: 'Google Gemini (Server-Side)',
      textModel: GEMINI_TEXT_MODEL,
      audioModel: GEMINI_AUDIO_MODEL
    });
  });

  // 1. Melhoria de texto com IA para atendimento WhatsApp
  router.post('/improve-text', async (req: Request, res: Response) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text) {
        res.status(400).json({ message: 'Informe o texto que deseja melhorar com a IA.' });
        return;
      }
      if (text.length > 6000) {
        res.status(400).json({ message: 'O texto excede o limite de 6.000 caracteres.' });
        return;
      }

      const result = await improveTextWithAi({
        text,
        tone: req.body?.tone as TextImprovementTone | undefined,
        companyName: typeof req.body?.companyName === 'string' ? req.body.companyName.slice(0, 140) : undefined,
        companyInstructions:
          typeof req.body?.companyInstructions === 'string' ? req.body.companyInstructions.slice(0, 2000) : undefined,
        customerName: typeof req.body?.customerName === 'string' ? req.body.customerName.slice(0, 120) : undefined
      });
      res.json(result);
    } catch (err) {
      const normalized = normalizeAiError(err);
      res.status(normalized.status).json({ message: normalized.message });
    }
  });

  // 2. Sugestão de resposta automática contextualizada
  router.post('/suggest-reply', async (req: Request, res: Response) => {
    try {
      const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      const messages = rawMessages
        .filter((m: unknown) => m && typeof m === 'object' && typeof (m as { text?: unknown }).text === 'string')
        .slice(-20)
        .map((m: Record<string, unknown>) => ({
          sender: (['cliente', 'atendente', 'bot', 'sistema'].includes(String(m.sender))
            ? String(m.sender)
            : 'cliente') as 'cliente' | 'atendente' | 'bot' | 'sistema',
          text: String(m.text).slice(0, 2500),
          timestamp: typeof m.timestamp === 'string' ? m.timestamp : undefined
        }));

      const result = await suggestReplyWithAi({
        messages,
        customerName: typeof req.body?.customerName === 'string' ? req.body.customerName.slice(0, 120) : undefined,
        queueName: typeof req.body?.queueName === 'string' ? req.body.queueName.slice(0, 120) : undefined,
        companyName: typeof req.body?.companyName === 'string' ? req.body.companyName.slice(0, 140) : undefined,
        assistantName: typeof req.body?.assistantName === 'string' ? req.body.assistantName.slice(0, 100) : undefined,
        defaultTone: typeof req.body?.defaultTone === 'string' ? req.body.defaultTone.slice(0, 80) : undefined,
        companyInstructions:
          typeof req.body?.companyInstructions === 'string' ? req.body.companyInstructions.slice(0, 2500) : undefined,
        serviceOrderContext:
          typeof req.body?.serviceOrderContext === 'string' ? req.body.serviceOrderContext.slice(0, 2000) : undefined
      });
      res.json(result);
    } catch (err) {
      const normalized = normalizeAiError(err);
      res.status(normalized.status).json({ message: normalized.message });
    }
  });

  // 3. Diagnóstico técnico estruturado de Ordem de Serviço
  router.post('/os-diagnosis', async (req: Request, res: Response) => {
    try {
      const equipment = typeof req.body?.equipment === 'string' ? req.body.equipment.trim() : '';
      const reportedIssue = typeof req.body?.reportedIssue === 'string' ? req.body.reportedIssue.trim() : '';

      if (!equipment || !reportedIssue) {
        res.status(400).json({ message: 'Informe o equipamento/serviço e o defeito relatado para gerar o diagnóstico.' });
        return;
      }

      const result = await diagnoseServiceOrderWithAi({
        orderCode: typeof req.body?.orderCode === 'string' ? req.body.orderCode.slice(0, 60) : undefined,
        clientName: typeof req.body?.clientName === 'string' ? req.body.clientName.slice(0, 120) : undefined,
        equipment: equipment.slice(0, 300),
        brandModel: typeof req.body?.brandModel === 'string' ? req.body.brandModel.slice(0, 200) : undefined,
        reportedIssue: reportedIssue.slice(0, 3000),
        technicalNotes: typeof req.body?.technicalNotes === 'string' ? req.body.technicalNotes.slice(0, 2000) : undefined,
        companyName: typeof req.body?.companyName === 'string' ? req.body.companyName.slice(0, 140) : undefined,
        companyInstructions:
          typeof req.body?.companyInstructions === 'string' ? req.body.companyInstructions.slice(0, 2000) : undefined
      });
      res.json(result);
    } catch (err) {
      const normalized = normalizeAiError(err);
      res.status(normalized.status).json({ message: normalized.message });
    }
  });

  // 4. Transcrição de áudios do WhatsApp com Gemini 3.5 Transcribe
  router.post('/transcribe-audio', async (req: Request, res: Response) => {
    try {
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'audio/webm';
      const baseMime = rawMime.split(';')[0].trim();

      if (!audioBase64) {
        res.status(400).json({ message: 'Nenhum arquivo de áudio foi enviado para transcrição.' });
        return;
      }
      if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
        res.status(400).json({
          message: `Formato de áudio não suportado (${baseMime}). Envie OGG, MP3, WAV, M4A ou WEBM.`
        });
        return;
      }
      if (audioBase64.length > 14_000_000) {
        res.status(400).json({ message: 'Áudio muito grande. Envie arquivos de até 10 MB.' });
        return;
      }

      const result = await transcribeAudioWithAi({
        audioBase64,
        mimeType: baseMime,
        customerName: typeof req.body?.customerName === 'string' ? req.body.customerName.slice(0, 120) : undefined,
        companyName: typeof req.body?.companyName === 'string' ? req.body.companyName.slice(0, 140) : undefined,
        companyInstructions:
          typeof req.body?.companyInstructions === 'string' ? req.body.companyInstructions.slice(0, 2000) : undefined,
        generateReply: req.body?.generateReply !== false
      });
      res.json(result);
    } catch (err) {
      const normalized = normalizeAiError(err);
      res.status(normalized.status).json({ message: normalized.message });
    }
  });

  // 5. Classificação e roteamento inteligente entre filas
  router.post('/route-intent', async (req: Request, res: Response) => {
    try {
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      const rawQueues = Array.isArray(req.body?.queues) ? req.body.queues : [];
      if (!message) {
        res.status(400).json({ message: 'Informe a mensagem do cliente para classificar a fila.' });
        return;
      }
      if (rawQueues.length === 0) {
        res.status(400).json({ message: 'Cadastre pelo menos uma fila de atendimento antes de rotear.' });
        return;
      }

      const queues = rawQueues.slice(0, 20).map((q: Record<string, unknown>) => ({
        id: String(q.id || ''),
        name: String(q.name || 'Geral').slice(0, 80),
        department: String(q.department || 'Atendimento').slice(0, 80),
        keywords: Array.isArray(q.keywords) ? q.keywords.map((k) => String(k).slice(0, 40)).slice(0, 15) : [],
        description: typeof q.description === 'string' ? q.description.slice(0, 250) : undefined
      }));

      const result = await routeIntentWithAi({
        message: message.slice(0, 2500),
        queues,
        companyName: typeof req.body?.companyName === 'string' ? req.body.companyName.slice(0, 140) : undefined,
        companyInstructions:
          typeof req.body?.companyInstructions === 'string' ? req.body.companyInstructions.slice(0, 2000) : undefined
      });
      res.json(result);
    } catch (err) {
      const normalized = normalizeAiError(err);
      res.status(normalized.status).json({ message: normalized.message });
    }
  });

  return router;
}

/**
 * Webhook unificado para receber mensagens reais de Evolution API, Z-API ou Meta Cloud API.
 * Quando o MySQL local está configurado, grava a mensagem recebida na conversa correspondente
 * dentro de `app_state_store['whatsapp_desk_state']`.
 */
export function createWhatsAppWebhookRouter(): Router {
  const router = Router();

  // Verificação de desafio GET da Meta WhatsApp Cloud API
  router.get('/webhook', (req: Request, res: Response) => {
    const verifyToken = (process.env.WHATSAPP_WEBHOOK_TOKEN || process.env.API_TOKEN || '').trim();
    const mode = String(req.query['hub.mode'] || '');
    const token = String(req.query['hub.verify_token'] || '');
    const challenge = String(req.query['hub.challenge'] || '');

    if (mode === 'subscribe' && challenge && (!verifyToken || constantTimeMatch(token, verifyToken))) {
      res.status(200).send(challenge);
      return;
    }
    res.status(200).json({
      status: 'ok',
      endpoint: '/api/whatsapp/webhook',
      supportedProviders: ['Evolution API', 'Z-API', 'Meta WhatsApp Cloud API']
    });
  });

  // Recebimento POST de mensagens recebidas via webhook
  router.post('/webhook', async (req: Request, res: Response) => {
    try {
      const configuredSecret = (process.env.WHATSAPP_WEBHOOK_TOKEN || '').trim();
      if (configuredSecret) {
        const provided =
          String(req.headers['x-webhook-token'] || req.query.token || '').trim() ||
          String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
        if (!provided || !constantTimeMatch(provided, configuredSecret)) {
          res.status(401).json({ message: 'Token de webhook inválido.' });
          return;
        }
      }

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};

      // Normaliza formatos comuns (Evolution API, Z-API, Meta Cloud API, JSON genérico)
      let phone = '';
      let customerName = '';
      let text = '';

      // Formato genérico / Z-API
      if (typeof body.phone === 'string') phone = body.phone;
      if (typeof body.from === 'string' && !phone) phone = body.from;
      if (typeof body.senderName === 'string') customerName = body.senderName;
      if (typeof body.pushName === 'string' && !customerName) customerName = body.pushName;
      if (typeof body.name === 'string' && !customerName) customerName = body.name;

      if (typeof body.text === 'string') {
        text = body.text;
      } else if (body.text && typeof body.text === 'object' && typeof (body.text as { message?: unknown }).message === 'string') {
        text = String((body.text as { message: string }).message);
      } else if (typeof body.message === 'string') {
        text = body.message;
      }

      // Formato Evolution API
      if (!phone && body.data && typeof body.data === 'object') {
        const dataObj = body.data as Record<string, unknown>;
        const keyObj = (dataObj.key || {}) as Record<string, unknown>;
        if (typeof keyObj.remoteJid === 'string') {
          phone = keyObj.remoteJid.replace(/@.*/, '');
        }
        if (typeof dataObj.pushName === 'string' && !customerName) {
          customerName = dataObj.pushName;
        }
        const msgObj = (dataObj.message || {}) as Record<string, unknown>;
        if (typeof msgObj.conversation === 'string') {
          text = msgObj.conversation;
        } else if (
          msgObj.extendedTextMessage &&
          typeof msgObj.extendedTextMessage === 'object' &&
          typeof (msgObj.extendedTextMessage as { text?: unknown }).text === 'string'
        ) {
          text = String((msgObj.extendedTextMessage as { text: string }).text);
        }
      }

      // Formato Meta WhatsApp Cloud API
      if (!phone && Array.isArray(body.entry)) {
        const firstEntry = body.entry[0] as Record<string, unknown> | undefined;
        const changes = Array.isArray(firstEntry?.changes) ? (firstEntry?.changes as Array<Record<string, unknown>>) : [];
        const val = (changes[0]?.value || {}) as Record<string, unknown>;
        const contacts = Array.isArray(val.contacts) ? (val.contacts as Array<Record<string, unknown>>) : [];
        const msgs = Array.isArray(val.messages) ? (val.messages as Array<Record<string, unknown>>) : [];
        if (msgs[0]) {
          phone = String(msgs[0].from || '');
          const textField = msgs[0].text as Record<string, unknown> | undefined;
          if (textField && typeof textField.body === 'string') {
            text = textField.body;
          }
        }
        if (contacts[0] && contacts[0].profile && typeof contacts[0].profile === 'object') {
          customerName = String((contacts[0].profile as { name?: unknown }).name || '');
        }
      }

      const cleanPhone = phone.replace(/\D/g, '').slice(0, 20);
      const cleanText = text.trim().slice(0, 4000);
      if (!cleanPhone || !cleanText) {
        res.status(200).json({ received: true, ignored: true, reason: 'Payload sem número ou mensagem de texto.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const inboundMessage = {
        id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        sender: 'cliente',
        type: 'text',
        text: cleanText,
        timestamp: nowIso
      };

      let persisted = false;
      if (isMysqlConfigured()) {
        await ensureMysqlSchema();
        const existing = (await getStateValue('whatsapp_desk_state')) as Record<string, unknown> | null;
        if (existing && typeof existing === 'object' && Array.isArray(existing.conversations)) {
          const conversations = [...(existing.conversations as Array<Record<string, unknown>>)];
          const queues = Array.isArray(existing.queues) ? (existing.queues as Array<Record<string, unknown>>) : [];
          const defaultQueueId = queues[0] && typeof queues[0].id === 'string' ? queues[0].id : 'queue-comercial';

          const idx = conversations.findIndex(
            (c) => String(c.customerPhone || '').replace(/\D/g, '').endsWith(cleanPhone.slice(-8))
          );

          if (idx >= 0) {
            const conv = { ...conversations[idx] };
            const prevMsgs = Array.isArray(conv.messages) ? conv.messages : [];
            conv.messages = [...prevMsgs, inboundMessage];
            conv.lastMessageAt = nowIso;
            conv.unreadCount = Number(conv.unreadCount || 0) + 1;
            if (conv.status === 'resolvido') conv.status = 'aguardando';
            conversations[idx] = conv;
          } else {
            conversations.unshift({
              id: `conv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
              customerName: customerName || `Cliente ${cleanPhone.slice(-4)}`,
              customerPhone: cleanPhone,
              queueId: defaultQueueId,
              status: 'aguardando',
              priority: 'normal',
              unreadCount: 1,
              lastMessageAt: nowIso,
              createdAt: nowIso,
              tags: ['Webhook'],
              messages: [inboundMessage]
            });
          }

          await setStateValue('whatsapp_desk_state', {
            ...existing,
            conversations
          });
          persisted = true;
        }
      }

      res.status(200).json({
        received: true,
        persisted,
        phone: cleanPhone,
        customerName: customerName || cleanPhone,
        message: inboundMessage
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ message: `Erro ao processar webhook WhatsApp: ${msg}` });
    }
  });

  return router;
}
