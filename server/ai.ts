import { GoogleGenAI } from '@google/genai';

export const GEMINI_TEXT_MODEL = 'gemini-helium';
export const GEMINI_AUDIO_MODEL = 'gemini-3.5-transcribe';

let cachedAiClient: GoogleGenAI | null = null;
let cachedAiKey = '';
let cachedAudioClient: GoogleGenAI | null = null;
let cachedAudioKey = '';

function getApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

export function isGeminiConfigured(): boolean {
  return getApiKey().length > 0;
}

function getAiClient(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY não configurada no servidor. Defina GEMINI_API_KEY no arquivo .env da VPS e reinicie o servidor.') as Error & { status?: number };
    err.status = 503;
    throw err;
  }
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
    cachedAiKey = apiKey;
  }
  return cachedAiClient;
}

function getAudioAiClient(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY não configurada no servidor. Defina GEMINI_API_KEY no arquivo .env da VPS e reinicie o servidor.') as Error & { status?: number };
    err.status = 503;
    throw err;
  }
  if (!cachedAudioClient || cachedAudioKey !== apiKey) {
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
    cachedAudioKey = apiKey;
  }
  return cachedAudioClient;
}

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const joined = obj.outputs
      .filter((o) => o && typeof o.text === 'string')
      .map((o) => o.text as string)
      .join('\n')
      .trim();
    if (joined) return joined;
  }
  return '';
}

function parseJsonResponse<T>(rawText: string): T {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

export function normalizeAiError(err: unknown): { status: number; message: string } {
  const statusFromErr =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
      ? (err as { status: number }).status
      : undefined;
  const rawMessage = err instanceof Error ? err.message : String(err || 'Erro desconhecido na IA');
  const lower = rawMessage.toLowerCase();

  if (statusFromErr === 503 || lower.includes('gemini_api_key não configurada')) {
    return { status: 503, message: rawMessage };
  }
  if (statusFromErr === 401 || statusFromErr === 403 || lower.includes('api key') || lower.includes('permission') || lower.includes('unauthenticated')) {
    return { status: 401, message: 'Chave GEMINI_API_KEY inválida ou sem permissão no servidor.' };
  }
  if (statusFromErr === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource exhausted')) {
    return { status: 429, message: 'Limite temporário da API Gemini atingido. Aguarde alguns segundos e tente novamente.' };
  }
  if (statusFromErr && statusFromErr >= 400 && statusFromErr < 500) {
    return { status: statusFromErr, message: rawMessage };
  }
  return { status: 500, message: `Falha ao processar solicitação na IA Gemini: ${rawMessage}` };
}

export type TextImprovementTone =
  | 'profissional'
  | 'amigavel'
  | 'objetivo'
  | 'tecnico'
  | 'cobranca_educada';

export interface ImproveTextParams {
  text: string;
  tone?: TextImprovementTone;
  companyName?: string;
  companyInstructions?: string;
  customerName?: string;
}

export async function improveTextWithAi(params: ImproveTextParams): Promise<{
  improvedText: string;
  notes: string;
}> {
  const toneLabels: Record<TextImprovementTone, string> = {
    profissional: 'profissional, educado, claro e confiável',
    amigavel: 'cordial, humano, acolhedor e natural para WhatsApp',
    objetivo: 'direto, curto e sem rodeios, mantendo educação',
    tecnico: 'técnico porém compreensível ao cliente, transmitindo autoridade',
    cobranca_educada: 'respeitoso, gentil e firme para lembrete de pagamento ou orçamento'
  };

  const tone = params.tone && params.tone in toneLabels ? params.tone : 'profissional';
  const ai = getAiClient();

  const systemInstruction = [
    `Você é o revisor de mensagens de atendimento via WhatsApp da empresa "${params.companyName || 'FIRE GESTÃO'}".`,
    'Corrija ortografia, concordância, pontuação e clareza da mensagem sem inventar valores, datas ou promessas que não estejam no texto original.',
    `Adote um tom ${toneLabels[tone]}.`,
    'Mantenha formatação natural de WhatsApp em português do Brasil (sem excesso de emojis).',
    params.companyInstructions ? `Diretrizes da empresa: ${params.companyInstructions}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = [
    params.customerName ? `Cliente destinatário: ${params.customerName}` : '',
    'Texto original escrito pelo atendente:',
    params.text
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: GEMINI_TEXT_MODEL,
    store: false,
    system_instruction: systemInstruction,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          improvedText: { type: 'string' },
          notes: { type: 'string' }
        },
        required: ['improvedText', 'notes']
      }
    }
  });

  const text = extractInteractionText(interaction);
  const parsed = parseJsonResponse<{ improvedText: string; notes: string }>(text);
  return {
    improvedText: String(parsed.improvedText || '').trim(),
    notes: String(parsed.notes || '').trim()
  };
}

export interface SuggestReplyParams {
  messages: Array<{ sender: 'cliente' | 'atendente' | 'bot' | 'sistema'; text: string; timestamp?: string }>;
  customerName?: string;
  queueName?: string;
  companyName?: string;
  assistantName?: string;
  defaultTone?: string;
  companyInstructions?: string;
  serviceOrderContext?: string;
}

export async function suggestReplyWithAi(params: SuggestReplyParams): Promise<{
  reply: string;
  shortReply: string;
  intentSummary: string;
}> {
  const ai = getAiClient();

  const history = params.messages
    .slice(-14)
    .map((m) => {
      const label =
        m.sender === 'cliente'
          ? `Cliente (${params.customerName || 'Contato'})`
          : m.sender === 'bot'
          ? 'Chatbot'
          : m.sender === 'sistema'
          ? 'Sistema'
          : 'Atendente';
      return `${label}: ${m.text}`;
    })
    .join('\n');

  const systemInstruction = [
    `Você é ${params.assistantName || 'Assistente de Atendimento'} da empresa "${params.companyName || 'FIRE GESTÃO'}".`,
    `Tom padrão: ${params.defaultTone || 'profissional e acolhedor'}.`,
    'Sugira uma resposta pronta para o atendente enviar ao cliente no WhatsApp em português do Brasil.',
    'Nunca invente preços, prazos fechados ou garantias não informadas no contexto.',
    params.queueName ? `Fila atual do atendimento: ${params.queueName}.` : '',
    params.companyInstructions ? `Instruções e políticas da empresa: ${params.companyInstructions}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = [
    params.serviceOrderContext ? `Contexto da OS/Cliente no ERP:\n${params.serviceOrderContext}` : '',
    'Histórico recente da conversa no WhatsApp:',
    history || '(Sem mensagens anteriores — escreva uma saudação inicial útil.)'
  ]
    .filter(Boolean)
    .join('\n\n');

  const interaction = await ai.interactions.create({
    model: GEMINI_TEXT_MODEL,
    store: false,
    system_instruction: systemInstruction,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          shortReply: { type: 'string' },
          intentSummary: { type: 'string' }
        },
        required: ['reply', 'shortReply', 'intentSummary']
      }
    }
  });

  const text = extractInteractionText(interaction);
  const parsed = parseJsonResponse<{ reply: string; shortReply: string; intentSummary: string }>(text);
  return {
    reply: String(parsed.reply || '').trim(),
    shortReply: String(parsed.shortReply || '').trim(),
    intentSummary: String(parsed.intentSummary || '').trim()
  };
}

export interface OsDiagnosisParams {
  orderCode?: string;
  clientName?: string;
  equipment: string;
  brandModel?: string;
  reportedIssue: string;
  technicalNotes?: string;
  companyName?: string;
  companyInstructions?: string;
}

export interface OsDiagnosisResult {
  summary: string;
  severity: 'baixa' | 'media' | 'alta' | 'critica';
  probableCauses: string[];
  diagnosticChecklist: string[];
  recommendedParts: string[];
  estimatedMinutes: number;
  safetyWarnings: string[];
  customerWhatsAppMessage: string;
}

export async function diagnoseServiceOrderWithAi(params: OsDiagnosisParams): Promise<OsDiagnosisResult> {
  const ai = getAiClient();

  const systemInstruction = [
    `Você é um Engenheiro Técnico Sênior de assistência técnica e manutenção da empresa "${params.companyName || 'FIRE GESTÃO'}".`,
    'Analise o equipamento e o defeito relatado na Ordem de Serviço e gere um diagnóstico técnico estruturado, prático e seguro em português do Brasil.',
    'Inclua também uma mensagem clara, tranquilizadora e profissional pronta para enviar ao cliente no WhatsApp explicando a pré-análise sem prometer valores fechados antes da inspeção presencial.',
    params.companyInstructions ? `Contexto e especialidades da empresa: ${params.companyInstructions}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = [
    params.orderCode ? `Código da OS: ${params.orderCode}` : '',
    params.clientName ? `Cliente: ${params.clientName}` : '',
    `Equipamento / Serviço: ${params.equipment}`,
    params.brandModel ? `Marca / Modelo: ${params.brandModel}` : '',
    `Defeito / Sintoma relatado: ${params.reportedIssue}`,
    params.technicalNotes ? `Observações técnicas adicionais: ${params.technicalNotes}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: GEMINI_TEXT_MODEL,
    store: false,
    system_instruction: systemInstruction,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          severity: { type: 'string', enum: ['baixa', 'media', 'alta', 'critica'] },
          probableCauses: { type: 'array', items: { type: 'string' } },
          diagnosticChecklist: { type: 'array', items: { type: 'string' } },
          recommendedParts: { type: 'array', items: { type: 'string' } },
          estimatedMinutes: { type: 'number' },
          safetyWarnings: { type: 'array', items: { type: 'string' } },
          customerWhatsAppMessage: { type: 'string' }
        },
        required: [
          'summary',
          'severity',
          'probableCauses',
          'diagnosticChecklist',
          'recommendedParts',
          'estimatedMinutes',
          'safetyWarnings',
          'customerWhatsAppMessage'
        ]
      }
    }
  });

  const text = extractInteractionText(interaction);
  const parsed = parseJsonResponse<OsDiagnosisResult>(text);
  return {
    summary: String(parsed.summary || '').trim(),
    severity: ['baixa', 'media', 'alta', 'critica'].includes(parsed.severity) ? parsed.severity : 'media',
    probableCauses: Array.isArray(parsed.probableCauses) ? parsed.probableCauses.map(String) : [],
    diagnosticChecklist: Array.isArray(parsed.diagnosticChecklist) ? parsed.diagnosticChecklist.map(String) : [],
    recommendedParts: Array.isArray(parsed.recommendedParts) ? parsed.recommendedParts.map(String) : [],
    estimatedMinutes: Number.isFinite(Number(parsed.estimatedMinutes)) ? Math.max(15, Math.round(Number(parsed.estimatedMinutes))) : 60,
    safetyWarnings: Array.isArray(parsed.safetyWarnings) ? parsed.safetyWarnings.map(String) : [],
    customerWhatsAppMessage: String(parsed.customerWhatsAppMessage || '').trim()
  };
}

export interface TranscribeAudioParams {
  audioBase64: string;
  mimeType: string;
  customerName?: string;
  companyName?: string;
  companyInstructions?: string;
  generateReply?: boolean;
}

export async function transcribeAudioWithAi(params: TranscribeAudioParams): Promise<{
  transcript: string;
  summary: string;
  suggestedReply: string;
}> {
  const audioAi = getAudioAiClient();
  const cleanBase64 = params.audioBase64.includes(',')
    ? params.audioBase64.split(',').pop() || ''
    : params.audioBase64;

  const normalizedMime = params.mimeType.split(';')[0].trim() || 'audio/webm';

  const transcribeInteraction = await audioAi.interactions.create({
    model: GEMINI_AUDIO_MODEL,
    store: false,
    input: [
      {
        type: 'text',
        text: 'Transcreva fielmente este áudio de atendimento em português do Brasil, corrigindo apenas pontuação para leitura clara. Retorne apenas a transcrição.'
      },
      {
        type: 'audio',
        data: cleanBase64,
        mime_type: normalizedMime
      }
    ]
  });

  const transcript = extractInteractionText(transcribeInteraction);

  if (!transcript) {
    throw new Error('Não foi possível extrair fala audível do arquivo de áudio enviado.');
  }

  let summary = '';
  let suggestedReply = '';

  if (params.generateReply !== false) {
    try {
      const suggestion = await suggestReplyWithAi({
        messages: [{ sender: 'cliente', text: `[Áudio transcrito] ${transcript}` }],
        customerName: params.customerName,
        companyName: params.companyName,
        companyInstructions: params.companyInstructions
      });
      summary = suggestion.intentSummary;
      suggestedReply = suggestion.reply;
    } catch {
      // Transcrição concluída com sucesso mesmo se o resumo opcional falhar
    }
  }

  return {
    transcript,
    summary,
    suggestedReply
  };
}

export interface RouteIntentParams {
  message: string;
  queues: Array<{ id: string; name: string; department: string; keywords: string[]; description?: string }>;
  companyName?: string;
  companyInstructions?: string;
}

export async function routeIntentWithAi(params: RouteIntentParams): Promise<{
  queueId: string;
  queueName: string;
  confidence: number;
  reason: string;
  suggestedReply: string;
}> {
  const ai = getAiClient();
  const queuesText = params.queues
    .map(
      (q) =>
        `- ID: "${q.id}" | Nome: "${q.name}" | Departamento: "${q.department}" | Palavras-chave: [${(q.keywords || []).join(', ')}]${q.description ? ` | Descrição: ${q.description}` : ''}`
    )
    .join('\n');

  const systemInstruction = [
    `Você é o roteador inteligente de atendimento WhatsApp da empresa "${params.companyName || 'FIRE GESTÃO'}".`,
    'Escolha a fila mais adequada dentre as filas disponíveis abaixo e escreva uma resposta curta e acolhedora confirmando o encaminhamento.',
    'Retorne exatamente um dos IDs de fila fornecidos.',
    params.companyInstructions ? `Instruções da empresa: ${params.companyInstructions}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `Filas disponíveis:\n${queuesText}\n\nMensagem recebida do cliente:\n"${params.message}"`;

  const interaction = await ai.interactions.create({
    model: GEMINI_TEXT_MODEL,
    store: false,
    system_instruction: systemInstruction,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          queueId: { type: 'string' },
          confidence: { type: 'number' },
          reason: { type: 'string' },
          suggestedReply: { type: 'string' }
        },
        required: ['queueId', 'confidence', 'reason', 'suggestedReply']
      }
    }
  });

  const text = extractInteractionText(interaction);
  const parsed = parseJsonResponse<{
    queueId: string;
    confidence: number;
    reason: string;
    suggestedReply: string;
  }>(text);

  const matchedQueue =
    params.queues.find((q) => q.id === parsed.queueId) ||
    params.queues[0];

  return {
    queueId: matchedQueue ? matchedQueue.id : parsed.queueId,
    queueName: matchedQueue ? matchedQueue.name : 'Atendimento Geral',
    confidence: Number.isFinite(Number(parsed.confidence))
      ? Math.min(100, Math.max(1, Math.round(Number(parsed.confidence) <= 1 ? Number(parsed.confidence) * 100 : Number(parsed.confidence))))
      : 85,
    reason: String(parsed.reason || '').trim(),
    suggestedReply: String(parsed.suggestedReply || '').trim()
  };
}
