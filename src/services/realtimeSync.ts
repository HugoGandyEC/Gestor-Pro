import type { ModuloId } from '../modulos/ativarModulos';
import { apiConfig, type ApiResourceKey } from './api';

export type SyncTriggerReason = 'mount' | 'tab_change' | 'visibility' | 'focus' | 'online' | 'poll' | 'ws_event' | 'manual';

export interface RealtimeChangeEvent {
  resource: ApiResourceKey | 'all';
  action?: 'created' | 'updated' | 'deleted' | 'refresh';
  id?: string;
  data?: unknown;
}

const ALL_CORE_RESOURCES: ApiResourceKey[] = [
  'serviceOrders',
  'directSales',
  'pdvSessions',
  'pdvMovements',
  'pdvReceipts',
  'clients',
  'products',
  'stockMovements',
  'generalExpenses',
  'employees'
];

/**
 * Mapeia cada tela/módulo ativo para os recursos REST estritamente necessários,
 * mantendo o polling leve e focado apenas na tela em uso.
 */
export const MODULE_RESOURCES_MAP: Record<ModuloId, ApiResourceKey[]> = {
  dashboard: ALL_CORE_RESOURCES,
  orders: ['serviceOrders', 'clients', 'products', 'pdvReceipts', 'employees'],
  sales: ['directSales', 'clients', 'products', 'pdvReceipts', 'employees'],
  pdv: ['pdvSessions', 'pdvMovements', 'pdvReceipts', 'serviceOrders', 'directSales', 'clients'],
  clients: ['clients'],
  products: ['products', 'stockMovements'],
  financial: ['generalExpenses', 'serviceOrders', 'directSales', 'pdvReceipts', 'employees'],
  employees: ['employees'],
  charts: ALL_CORE_RESOURCES,
  profitability: ['serviceOrders', 'directSales', 'generalExpenses', 'employees', 'products'],
  accounting: ['serviceOrders', 'directSales', 'generalExpenses', 'pdvReceipts'],
  operational: ['generalExpenses', 'employees'],
  fleet: ['employees', 'generalExpenses'],
  initialCosts: ['generalExpenses'],
  cadastros: ['clients', 'products', 'employees'],
  cardOperators: ['serviceOrders', 'directSales', 'pdvMovements'],
  suppliers: ['products'],
  agenda: ['serviceOrders', 'clients', 'employees'],
  whatsappDesk: ['serviceOrders', 'clients', 'employees'],
  customerPortal: ['serviceOrders', 'directSales', 'clients', 'pdvReceipts'],
  googleDrive: [],
  configuracoes: [],
  documentation: []
};

export function getResourcesForModule(moduleId: ModuloId): ApiResourceKey[] {
  return MODULE_RESOURCES_MAP[moduleId] || ALL_CORE_RESOURCES;
}

/**
 * Converte nomes de canais/eventos emitidos pela VPS (REST/WS/Socket.io)
 * para a chave interna de recurso do front-end.
 */
function mapServerResourceName(raw?: string): ApiResourceKey | 'all' | null {
  if (!raw) return null;
  const normalized = raw.toLowerCase().trim();
  if (normalized === 'all' || normalized === '*' || normalized === 'sync') return 'all';
  if (normalized.includes('ordem') || normalized.includes('service_order') || normalized === 'os') {
    return 'serviceOrders';
  }
  if (normalized.includes('venda') || normalized.includes('sale')) {
    return 'directSales';
  }
  if (normalized.includes('sessao') || normalized.includes('sessoes') || normalized.includes('cash_session')) {
    return 'pdvSessions';
  }
  if (normalized.includes('moviment') && normalized.includes('pdv')) {
    return 'pdvMovements';
  }
  if (normalized.includes('recibo') || normalized.includes('receipt')) {
    return 'pdvReceipts';
  }
  if (normalized === 'pdv' || normalized.includes('caixa')) {
    return 'all';
  }
  if (normalized.includes('cliente') || normalized.includes('client')) {
    return 'clients';
  }
  if (normalized.includes('moviment') && (normalized.includes('estoque') || normalized.includes('stock'))) {
    return 'stockMovements';
  }
  if (normalized.includes('produto') || normalized.includes('estoque') || normalized.includes('stock')) {
    return 'products';
  }
  if (normalized.includes('despesa') || normalized.includes('financeir') || normalized.includes('expense')) {
    return 'generalExpenses';
  }
  if (normalized.includes('funcionario') || normalized.includes('employee') || normalized.includes('equipe')) {
    return 'employees';
  }
  return null;
}

/**
 * Interpreta tanto payloads JSON puros de WebSocket quanto frames Socket.io (Engine.IO v4: `42["evento", payload]`).
 */
function parseIncomingSocketMessage(raw: string): RealtimeChangeEvent | null {
  if (!raw || typeof raw !== 'string') return null;

  // Socket.io Engine.IO ping/pong frame ("2" -> responder "3")
  if (raw === '2' || raw === '3' || raw.startsWith('0{') || raw === '40') {
    return null;
  }

  let eventName = '';
  let payload: Record<string, unknown> | null = null;

  // Frame Socket.io: 42["ordens-servico:updated", { ... }]
  if (raw.startsWith('42')) {
    try {
      const tuple = JSON.parse(raw.slice(2));
      if (Array.isArray(tuple) && tuple.length >= 1) {
        eventName = String(tuple[0] || '');
        if (tuple[1] && typeof tuple[1] === 'object') {
          payload = tuple[1] as Record<string, unknown>;
        }
      }
    } catch {
      return null;
    }
  } else {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        payload = parsed as Record<string, unknown>;
        eventName = String(payload.event || payload.type || payload.channel || '');
      }
    } catch {
      return null;
    }
  }

  const rawResource =
    (payload && typeof payload.resource === 'string' && payload.resource) ||
    (payload && typeof payload.entity === 'string' && payload.entity) ||
    eventName.split(/[:./]/)[0];

  const resource = mapServerResourceName(rawResource);
  if (!resource) return null;

  const rawAction =
    (payload && typeof payload.action === 'string' && payload.action) ||
    eventName.split(/[:./]/)[1] ||
    'refresh';

  const normalizedAction = rawAction.toLowerCase();
  const action: RealtimeChangeEvent['action'] =
    normalizedAction.includes('creat') || normalizedAction.includes('add')
      ? 'created'
      : normalizedAction.includes('updat') || normalizedAction.includes('edit')
      ? 'updated'
      : normalizedAction.includes('delet') || normalizedAction.includes('remov')
      ? 'deleted'
      : 'refresh';

  return {
    resource,
    action,
    id: payload && typeof payload.id === 'string' ? payload.id : undefined,
    data: payload?.data
  };
}

export interface RealtimeSyncOptions {
  pollIntervalMs?: number;
  focusCooldownMs?: number;
  onSyncTrigger: (reason: SyncTriggerReason, resources?: ApiResourceKey[]) => void;
  onSocketEvent?: (event: RealtimeChangeEvent) => void;
}

export interface RealtimeSyncController {
  start: () => void;
  stop: () => void;
}

/**
 * Controlador de sincronização automática:
 * 1. Revalida quando a aba ou PWA mobile volta ao foco (visibilitychange, focus, online)
 * 2. Executa polling leve configurável apenas quando a tela está visível e online
 * 3. Conecta automaticamente via WebSocket (nativo ou Socket.io v4) se VITE_WS_URL estiver definido
 */
export function createRealtimeSyncController(
  options: RealtimeSyncOptions
): RealtimeSyncController {
  const pollIntervalMs = options.pollIntervalMs ?? apiConfig.pollIntervalMs;
  const focusCooldownMs = options.focusCooldownMs ?? 3000;

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let ws: WebSocket | null = null;
  let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let wsAttempt = 0;
  let lastFocusSyncTs = 0;
  let stopped = true;

  const triggerWithCooldown = (reason: 'visibility' | 'focus' | 'online') => {
    if (stopped) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const now = Date.now();
    if (now - lastFocusSyncTs < focusCooldownMs) return;
    lastFocusSyncTs = now;
    options.onSyncTrigger(reason);
  };

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      triggerWithCooldown('visibility');
    }
  };

  const handleWindowFocus = () => {
    triggerWithCooldown('focus');
  };

  const handleOnline = () => {
    triggerWithCooldown('online');
  };

  const scheduleWsReconnect = () => {
    if (stopped || !apiConfig.wsUrl) return;
    if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
    const delay = Math.min(30000, 2000 * Math.pow(2, wsAttempt));
    wsAttempt = Math.min(wsAttempt + 1, 5);
    wsReconnectTimer = setTimeout(() => {
      if (!stopped) connectWebSocket();
    }, delay);
  };

  const connectWebSocket = () => {
    if (stopped || !apiConfig.wsUrl || typeof WebSocket === 'undefined') return;
    try {
      const socket = new WebSocket(apiConfig.wsUrl);
      ws = socket;

      socket.onopen = () => {
        const wasReconnect = wsAttempt > 0;
        wsAttempt = 0;
        if (wasReconnect) {
          options.onSyncTrigger('ws_event');
        }
      };

      socket.onmessage = (msg) => {
        if (typeof msg.data !== 'string') return;
        // Responde ao heartbeat Engine.IO v4 se o servidor usar Socket.io
        if (msg.data === '2') {
          try {
            socket.send('3');
          } catch {}
          return;
        }
        const parsed = parseIncomingSocketMessage(msg.data);
        if (!parsed) return;
        if (options.onSocketEvent) {
          options.onSocketEvent(parsed);
        } else {
          options.onSyncTrigger(
            'ws_event',
            parsed.resource === 'all' ? undefined : [parsed.resource]
          );
        }
      };

      socket.onclose = () => {
        ws = null;
        scheduleWsReconnect();
      };

      socket.onerror = () => {
        try {
          socket.close();
        } catch {}
      };
    } catch {
      scheduleWsReconnect();
    }
  };

  return {
    start() {
      if (!stopped) return;
      stopped = false;

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('focus', handleWindowFocus);
        window.addEventListener('online', handleOnline);
      }

      if (apiConfig.isConfigured && pollIntervalMs > 0) {
        pollTimer = setInterval(() => {
          if (stopped) return;
          if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          options.onSyncTrigger('poll');
        }, pollIntervalMs);
      }

      if (apiConfig.wsUrl) {
        connectWebSocket();
      }
    },

    stop() {
      stopped = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleWindowFocus);
        window.removeEventListener('online', handleOnline);
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (wsReconnectTimer) {
        clearTimeout(wsReconnectTimer);
        wsReconnectTimer = null;
      }
      if (ws) {
        try {
          ws.onclose = null;
          ws.close();
        } catch {}
        ws = null;
      }
    }
  };
}
