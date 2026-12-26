import type {
  AuthUser,
  CashRegisterMovement,
  CashRegisterSession,
  Client,
  CompanyAppointment,
  CompanySettings,
  DirectSale,
  Employee,
  GeneralExpense,
  OsAiDiagnosisResult,
  PaymentReceipt,
  Product,
  ServiceOrder,
  StockMovement,
  Supplier,
  TextImprovementTone,
  Vehicle,
  VehicleMaintenance
} from '../types';

export type AppStateStoreKey =
  | 'company_settings'
  | 'supplier_product_mappings'
  | 'stock_import_records'
  | 'service_catalog'
  | 'checklist_templates'
  | 'warranty_policies'
  | 'card_operators'
  | 'card_rates'
  | 'sequence_settings'
  | 'setup_costs'
  | 'customer_tickets'
  | 'audit_logs'
  | 'product_taxonomies'
  | 'pagbank_transactions'
  | 'whatsapp_desk_state'
  | 'ai_assistant_config';

export interface ApiHealthStatus {
  status: string;
  mode?: string;
  database?: {
    driver: string;
    configured: boolean;
    connected: boolean;
  };
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type ApiResourceKey =
  | 'serviceOrders'
  | 'directSales'
  | 'pdvSessions'
  | 'pdvMovements'
  | 'pdvReceipts'
  | 'clients'
  | 'products'
  | 'stockMovements'
  | 'generalExpenses'
  | 'employees';

export interface ResourceSyncState {
  status: 'idle' | 'loading' | 'success' | 'empty' | 'error';
  error: string | null;
  errorStatus: number | null;
  lastSyncedAt: string | null;
  itemCount: number;
}

export interface ApiErrorInfo {
  message: string;
  status?: number;
  endpoint?: string;
  method?: HttpMethod;
  timestamp: string;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly endpoint: string;
  public readonly method: HttpMethod;
  public readonly details?: unknown;
  public readonly isNetworkError: boolean;
  public readonly isTimeout: boolean;
  public readonly isAuthError: boolean;

  constructor(params: {
    message: string;
    status: number;
    code: string;
    endpoint: string;
    method: HttpMethod;
    details?: unknown;
    isNetworkError?: boolean;
    isTimeout?: boolean;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.endpoint = params.endpoint;
    this.method = params.method;
    this.details = params.details;
    this.isNetworkError = Boolean(params.isNetworkError);
    this.isTimeout = Boolean(params.isTimeout);
    this.isAuthError = params.status === 401 || params.status === 403;
  }
}

function sanitizeBaseUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  // Allow relative API path (e.g. "/api")
  if (trimmed.startsWith('/')) {
    return trimmed.replace(/\/+$/, '');
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return trimmed.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function sanitizeWsUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== 'ws:' &&
      parsed.protocol !== 'wss:' &&
      parsed.protocol !== 'http:' &&
      parsed.protocol !== 'https:'
    ) {
      return '';
    }
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'ws:';
    } else if (parsed.protocol === 'https:') {
      parsed.protocol = 'wss:';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function parsePollIntervalMs(raw?: string): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 20000; // Padrão: 20 segundos
  }
  return Math.min(120000, Math.max(10000, Math.round(parsed)));
}

const envBaseUrl = sanitizeBaseUrl(import.meta.env.VITE_API_URL as string | undefined);
const envApiToken = ((import.meta.env.VITE_API_TOKEN as string | undefined) || '').trim();
const envWsUrl = sanitizeWsUrl(import.meta.env.VITE_WS_URL as string | undefined);
const envPollIntervalMs = parsePollIntervalMs(
  import.meta.env.VITE_API_POLL_INTERVAL_MS as string | undefined
);

// URL base e token em memória (nunca salvos em localStorage ou sessionStorage)
let runtimeBaseUrl: string = envBaseUrl;
let runtimeApiToken: string = envApiToken;

export const apiConfig = {
  get baseUrl(): string {
    return runtimeBaseUrl;
  },
  wsUrl: envWsUrl,
  pollIntervalMs: envPollIntervalMs,
  defaultTimeoutMs: 15000,
  get isConfigured(): boolean {
    return Boolean(runtimeBaseUrl);
  },
  get hasToken(): boolean {
    return Boolean(runtimeApiToken);
  }
};

export function setRuntimeApiBaseUrl(url: string | null | undefined): void {
  runtimeBaseUrl = sanitizeBaseUrl(url || '');
}

export function setRuntimeApiToken(token: string | null | undefined): void {
  runtimeApiToken = (token || '').trim();
}

export function clearRuntimeApiToken(): void {
  runtimeApiToken = envApiToken;
}

export function getFriendlyHttpErrorMessage(status: number, serverMessage?: string): string {
  const cleanServerMsg =
    typeof serverMessage === 'string' && serverMessage.trim().length > 0 && serverMessage.trim().length <= 240
      ? serverMessage.trim()
      : '';

  if (cleanServerMsg) {
    return cleanServerMsg;
  }

  switch (status) {
    case 400:
      return 'Dados inválidos enviados ao servidor (HTTP 400). Revise os campos preenchidos.';
    case 401:
      return 'Autenticação não autorizada (HTTP 401). Verifique o token VITE_API_TOKEN configurado.';
    case 403:
      return 'Acesso negado para esta operação (HTTP 403).';
    case 404:
      return 'Recurso ou endpoint não encontrado na API (HTTP 404).';
    case 409:
      return 'Conflito de registro detectado no servidor (HTTP 409). Atualize os dados e tente novamente.';
    case 422:
      return 'Erro de validação nos dados enviados (HTTP 422).';
    case 429:
      return 'Muitas requisições em sequência (HTTP 429). Aguarde alguns segundos.';
    case 500:
      return 'Erro interno no servidor da API (HTTP 500).';
    case 502:
    case 503:
    case 504:
      return `Servidor da API temporariamente indisponível (HTTP ${status}).`;
    default:
      return status > 0
        ? `Falha na comunicação com o servidor (HTTP ${status}).`
        : 'Não foi possível conectar ao servidor da API. Verifique sua conexão e a URL configurada.';
  }
}

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  timeoutMs?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

function buildRequestUrl(path: string, query?: RequestOptions['query']): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const fullPath = `${apiConfig.baseUrl}${normalizedPath}`;

  if (!query) return fullPath;

  const searchParams = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  });
  const qs = searchParams.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

function extractErrorMessageFromBody(payload: unknown): string | undefined {
  if (!payload) return undefined;
  if (typeof payload === 'string') return payload;
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (typeof record.message === 'string') return record.message;
    if (typeof record.error === 'string') return record.error;
    if (typeof record.detail === 'string') return record.detail;
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as Record<string, unknown>;
      if (typeof nested.message === 'string') return nested.message;
    }
  }
  return undefined;
}

function unwrapListPayload<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.data)) return obj.data as T[];
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.results)) return obj.results as T[];
  }
  return [];
}

function unwrapItemPayload<T>(payload: unknown, fallback?: T): T {
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if ('data' in obj && obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
      return obj.data as T;
    }
    return payload as T;
  }
  if (fallback !== undefined) return fallback;
  return payload as T;
}

async function httpRequest<T>(
  method: HttpMethod,
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  if (!apiConfig.isConfigured) {
    throw new ApiError({
      message: 'API REST não configurada (defina VITE_API_URL no ambiente).',
      status: 0,
      code: 'API_NOT_CONFIGURED',
      endpoint: path,
      method,
      isNetworkError: true
    });
  }

  const url = buildRequestUrl(path, options.query);
  const timeoutMs = options.timeoutMs ?? apiConfig.defaultTimeoutMs;
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers || {})
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (runtimeApiToken) {
    headers['Authorization'] = `Bearer ${runtimeApiToken}`;
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal
    });

    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    let parsedBody: unknown = null;

    if (response.status !== 204) {
      const rawText = await response.text();
      if (rawText.trim().length > 0) {
        if (isJson) {
          try {
            parsedBody = JSON.parse(rawText);
          } catch {
            parsedBody = rawText;
          }
        } else {
          try {
            parsedBody = JSON.parse(rawText);
          } catch {
            parsedBody = rawText;
          }
        }
      }
    }

    if (!response.ok) {
      const serverMsg = extractErrorMessageFromBody(parsedBody);
      throw new ApiError({
        message: getFriendlyHttpErrorMessage(response.status, serverMsg),
        status: response.status,
        code: `HTTP_${response.status}`,
        endpoint: path,
        method,
        details: parsedBody
      });
    }

    return parsedBody as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }

    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    if (isAbort) {
      throw new ApiError({
        message: 'Tempo limite excedido ao aguardar resposta do servidor da API.',
        status: 408,
        code: 'TIMEOUT',
        endpoint: path,
        method,
        isTimeout: true,
        isNetworkError: true
      });
    }

    throw new ApiError({
      message: getFriendlyHttpErrorMessage(0),
      status: 0,
      code: 'NETWORK_ERROR',
      endpoint: path,
      method,
      isNetworkError: true
    });
  } finally {
    globalThis.clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export const apiClient = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'body'>) =>
    httpRequest<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>) =>
    httpRequest<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>) =>
    httpRequest<T>('PUT', path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>) =>
    httpRequest<T>('PATCH', path, { ...options, body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, 'body'>) =>
    httpRequest<T>('DELETE', path, options)
};

function encodeId(id: string): string {
  return encodeURIComponent(id);
}

/**
 * Repositórios REST centralizados de todos os módulos do FIRE GESTÃO.
 * Nenhum componente visual deve chamar fetch() diretamente para dados de negócio.
 */
export const erpApi = {
  // 1. Ordens de Serviço
  serviceOrders: {
    async list(query?: { status?: string; monthYear?: string }): Promise<ServiceOrder[]> {
      const res = await apiClient.get<unknown>('/ordens-servico', { query });
      return unwrapListPayload<ServiceOrder>(res);
    },
    async getById(id: string): Promise<ServiceOrder> {
      const res = await apiClient.get<unknown>(`/ordens-servico/${encodeId(id)}`);
      return unwrapItemPayload<ServiceOrder>(res);
    },
    async create(payload: ServiceOrder): Promise<ServiceOrder> {
      const res = await apiClient.post<unknown>('/ordens-servico', payload);
      return unwrapItemPayload<ServiceOrder>(res, payload);
    },
    async update(id: string, payload: Partial<ServiceOrder>): Promise<ServiceOrder> {
      const res = await apiClient.put<unknown>(`/ordens-servico/${encodeId(id)}`, payload);
      return unwrapItemPayload<ServiceOrder>(res, payload as ServiceOrder);
    },
    async remove(id: string): Promise<void> {
      await apiClient.delete(`/ordens-servico/${encodeId(id)}`);
    }
  },

  // 2. Vendas Diretas / Balcão
  directSales: {
    async list(query?: { status?: string; monthYear?: string }): Promise<DirectSale[]> {
      const res = await apiClient.get<unknown>('/vendas', { query });
      return unwrapListPayload<DirectSale>(res);
    },
    async getById(id: string): Promise<DirectSale> {
      const res = await apiClient.get<unknown>(`/vendas/${encodeId(id)}`);
      return unwrapItemPayload<DirectSale>(res);
    },
    async create(payload: DirectSale): Promise<DirectSale> {
      const res = await apiClient.post<unknown>('/vendas', payload);
      return unwrapItemPayload<DirectSale>(res, payload);
    },
    async update(id: string, payload: Partial<DirectSale>): Promise<DirectSale> {
      const res = await apiClient.put<unknown>(`/vendas/${encodeId(id)}`, payload);
      return unwrapItemPayload<DirectSale>(res, payload as DirectSale);
    },
    async remove(id: string): Promise<void> {
      await apiClient.delete(`/vendas/${encodeId(id)}`);
    }
  },

  // 3. PDV / Frente de Caixa (Sessões, Movimentações e Recibos)
  pdv: {
    async listSessions(): Promise<CashRegisterSession[]> {
      const res = await apiClient.get<unknown>('/pdv/sessoes');
      return unwrapListPayload<CashRegisterSession>(res);
    },
    async createSession(payload: CashRegisterSession): Promise<CashRegisterSession> {
      const res = await apiClient.post<unknown>('/pdv/sessoes', payload);
      return unwrapItemPayload<CashRegisterSession>(res, payload);
    },
    async updateSession(
      id: string,
      payload: Partial<CashRegisterSession>
    ): Promise<CashRegisterSession> {
      const res = await apiClient.put<unknown>(`/pdv/sessoes/${encodeId(id)}`, payload);
      return unwrapItemPayload<CashRegisterSession>(res, payload as CashRegisterSession);
    },

    async listMovements(query?: { sessionId?: string }): Promise<CashRegisterMovement[]> {
      const res = await apiClient.get<unknown>('/pdv/movimentacoes', { query });
      return unwrapListPayload<CashRegisterMovement>(res);
    },
    async createMovement(payload: CashRegisterMovement): Promise<CashRegisterMovement> {
      const res = await apiClient.post<unknown>('/pdv/movimentacoes', payload);
      return unwrapItemPayload<CashRegisterMovement>(res, payload);
    },
    async updateMovement(
      id: string,
      payload: Partial<CashRegisterMovement>
    ): Promise<CashRegisterMovement> {
      const res = await apiClient.put<unknown>(`/pdv/movimentacoes/${encodeId(id)}`, payload);
      return unwrapItemPayload<CashRegisterMovement>(res, payload as CashRegisterMovement);
    },
    async removeMovement(id: string): Promise<void> {
      await apiClient.delete(`/pdv/movimentacoes/${encodeId(id)}`);
    },

    async listReceipts(query?: { sourceType?: 'os' | 'venda'; sourceId?: string }): Promise<PaymentReceipt[]> {
      const res = await apiClient.get<unknown>('/pdv/recibos', { query });
      return unwrapListPayload<PaymentReceipt>(res);
    },
    async createReceipt(payload: PaymentReceipt): Promise<PaymentReceipt> {
      const res = await apiClient.post<unknown>('/pdv/recibos', payload);
      return unwrapItemPayload<PaymentReceipt>(res, payload);
    },
    async updateReceipt(id: string, payload: Partial<PaymentReceipt>): Promise<PaymentReceipt> {
      const res = await apiClient.put<unknown>(`/pdv/recibos/${encodeId(id)}`, payload);
      return unwrapItemPayload<PaymentReceipt>(res, payload as PaymentReceipt);
    },
    async removeReceipt(id: string): Promise<void> {
      await apiClient.delete(`/pdv/recibos/${encodeId(id)}`);
    }
  },

  // 4. Clientes
  clients: {
    async list(query?: { search?: string }): Promise<Client[]> {
      const res = await apiClient.get<unknown>('/clientes', { query });
      return unwrapListPayload<Client>(res);
    },
    async getById(id: string): Promise<Client> {
      const res = await apiClient.get<unknown>(`/clientes/${encodeId(id)}`);
      return unwrapItemPayload<Client>(res);
    },
    async create(payload: Client): Promise<Client> {
      const res = await apiClient.post<unknown>('/clientes', payload);
      return unwrapItemPayload<Client>(res, payload);
    },
    async batchCreate(
      clients: Client[],
      mode: 'append' | 'replace' = 'append'
    ): Promise<{ importedCount: number; clients: Client[] }> {
      return apiClient.post<{ importedCount: number; clients: Client[] }>('/clientes/lote', {
        clients,
        mode
      });
    },
    async update(id: string, payload: Partial<Client>): Promise<Client> {
      const res = await apiClient.put<unknown>(`/clientes/${encodeId(id)}`, payload);
      return unwrapItemPayload<Client>(res, payload as Client);
    },
    async remove(id: string): Promise<void> {
      await apiClient.delete(`/clientes/${encodeId(id)}`);
    }
  },

  // 5. Estoque (Produtos e Movimentações Kardex)
  stock: {
    async listProducts(query?: { search?: string; category?: string }): Promise<Product[]> {
      const res = await apiClient.get<unknown>('/estoque/produtos', { query });
      return unwrapListPayload<Product>(res);
    },
    async getProductById(id: string): Promise<Product> {
      const res = await apiClient.get<unknown>(`/estoque/produtos/${encodeId(id)}`);
      return unwrapItemPayload<Product>(res);
    },
    async createProduct(payload: Product): Promise<Product> {
      const res = await apiClient.post<unknown>('/estoque/produtos', payload);
      return unwrapItemPayload<Product>(res, payload);
    },
    async batchCreateProducts(
      products: Product[],
      mode: 'append' | 'replace' = 'append'
    ): Promise<{ importedCount: number; products: Product[] }> {
      const res = await apiClient.post<{ importedCount?: number; products?: Product[] }>(
        '/estoque/produtos/lote',
        { products, mode }
      );
      return {
        importedCount: res?.importedCount ?? products.length,
        products: Array.isArray(res?.products) ? res.products : products,
      };
    },
    async updateProduct(id: string, payload: Partial<Product>): Promise<Product> {
      const res = await apiClient.put<unknown>(`/estoque/produtos/${encodeId(id)}`, payload);
      return unwrapItemPayload<Product>(res, payload as Product);
    },
    async removeProduct(id: string): Promise<void> {
      await apiClient.delete(`/estoque/produtos/${encodeId(id)}`);
    },

    async listMovements(query?: { productId?: string }): Promise<StockMovement[]> {
      const res = await apiClient.get<unknown>('/estoque/movimentacoes', { query });
      return unwrapListPayload<StockMovement>(res);
    },
    async createMovement(payload: StockMovement): Promise<StockMovement> {
      const res = await apiClient.post<unknown>('/estoque/movimentacoes', payload);
      return unwrapItemPayload<StockMovement>(res, payload);
    }
  },

  // 6. Financeiro (Despesas / Contas a Pagar)
  financial: {
    async listExpenses(query?: { monthYear?: string; isPaid?: boolean }): Promise<GeneralExpense[]> {
      const res = await apiClient.get<unknown>('/financeiro/despesas', { query });
      return unwrapListPayload<GeneralExpense>(res);
    },
    async getExpenseById(id: string): Promise<GeneralExpense> {
      const res = await apiClient.get<unknown>(`/financeiro/despesas/${encodeId(id)}`);
      return unwrapItemPayload<GeneralExpense>(res);
    },
    async createExpense(payload: GeneralExpense): Promise<GeneralExpense> {
      const res = await apiClient.post<unknown>('/financeiro/despesas', payload);
      return unwrapItemPayload<GeneralExpense>(res, payload);
    },
    async updateExpense(id: string, payload: Partial<GeneralExpense>): Promise<GeneralExpense> {
      const res = await apiClient.put<unknown>(`/financeiro/despesas/${encodeId(id)}`, payload);
      return unwrapItemPayload<GeneralExpense>(res, payload as GeneralExpense);
    },
    async removeExpense(id: string): Promise<void> {
      await apiClient.delete(`/financeiro/despesas/${encodeId(id)}`);
    }
  },

  // 7. Funcionários / Equipe
  employees: {
    async list(): Promise<Employee[]> {
      const res = await apiClient.get<unknown>('/funcionarios');
      return unwrapListPayload<Employee>(res);
    },
    async getById(id: string): Promise<Employee> {
      const res = await apiClient.get<unknown>(`/funcionarios/${encodeId(id)}`);
      return unwrapItemPayload<Employee>(res);
    },
    async create(payload: Employee): Promise<Employee> {
      const res = await apiClient.post<unknown>('/funcionarios', payload);
      return unwrapItemPayload<Employee>(res, payload);
    },
    async update(id: string, payload: Partial<Employee>): Promise<Employee> {
      const res = await apiClient.put<unknown>(`/funcionarios/${encodeId(id)}`, payload);
      return unwrapItemPayload<Employee>(res, payload as Employee);
    },
    async remove(id: string): Promise<void> {
      await apiClient.delete(`/funcionarios/${encodeId(id)}`);
    }
  },

  // Recursos complementares (opcionais no backend VPS — falhas isoladas não bloqueiam os 7 módulos principais)
  suppliers: {
    async list(): Promise<Supplier[]> {
      const res = await apiClient.get<unknown>('/fornecedores');
      return unwrapListPayload<Supplier>(res);
    },
    async create(payload: Supplier): Promise<Supplier> {
      const res = await apiClient.post<unknown>('/fornecedores', payload);
      return unwrapItemPayload<Supplier>(res, payload);
    },
    async update(id: string, payload: Partial<Supplier>): Promise<Supplier> {
      const res = await apiClient.put<unknown>(`/fornecedores/${encodeId(id)}`, payload);
      return unwrapItemPayload<Supplier>(res, payload as Supplier);
    },
    async remove(id: string): Promise<void> {
      await apiClient.delete(`/fornecedores/${encodeId(id)}`);
    }
  },

  fleet: {
    async listVehicles(): Promise<Vehicle[]> {
      const res = await apiClient.get<unknown>('/frota/veiculos');
      return unwrapListPayload<Vehicle>(res);
    },
    async createVehicle(payload: Vehicle): Promise<Vehicle> {
      const res = await apiClient.post<unknown>('/frota/veiculos', payload);
      return unwrapItemPayload<Vehicle>(res, payload);
    },
    async updateVehicle(id: string, payload: Partial<Vehicle>): Promise<Vehicle> {
      const res = await apiClient.put<unknown>(`/frota/veiculos/${encodeId(id)}`, payload);
      return unwrapItemPayload<Vehicle>(res, payload as Vehicle);
    },
    async removeVehicle(id: string): Promise<void> {
      await apiClient.delete(`/frota/veiculos/${encodeId(id)}`);
    },
    async listMaintenances(): Promise<VehicleMaintenance[]> {
      const res = await apiClient.get<unknown>('/frota/manutencoes');
      return unwrapListPayload<VehicleMaintenance>(res);
    },
    async createMaintenance(payload: VehicleMaintenance): Promise<VehicleMaintenance> {
      const res = await apiClient.post<unknown>('/frota/manutencoes', payload);
      return unwrapItemPayload<VehicleMaintenance>(res, payload);
    },
    async removeMaintenance(id: string): Promise<void> {
      await apiClient.delete(`/frota/manutencoes/${encodeId(id)}`);
    }
  },

  appointments: {
    async list(): Promise<CompanyAppointment[]> {
      const res = await apiClient.get<unknown>('/agendamentos');
      return unwrapListPayload<CompanyAppointment>(res);
    },
    async create(payload: CompanyAppointment): Promise<CompanyAppointment> {
      const res = await apiClient.post<unknown>('/agendamentos', payload);
      return unwrapItemPayload<CompanyAppointment>(res, payload);
    },
    async update(id: string, payload: Partial<CompanyAppointment>): Promise<CompanyAppointment> {
      const res = await apiClient.put<unknown>(`/agendamentos/${encodeId(id)}`, payload);
      return unwrapItemPayload<CompanyAppointment>(res, payload as CompanyAppointment);
    },
    async remove(id: string): Promise<void> {
      await apiClient.delete(`/agendamentos/${encodeId(id)}`);
    }
  },

  settings: {
    async getCompany(): Promise<CompanySettings> {
      const res = await apiClient.get<unknown>('/configuracoes/empresa');
      return unwrapItemPayload<CompanySettings>(res);
    },
    async updateCompany(payload: Partial<CompanySettings>): Promise<CompanySettings> {
      const res = await apiClient.put<unknown>('/configuracoes/empresa', payload);
      return unwrapItemPayload<CompanySettings>(res, payload as CompanySettings);
    }
  },

  // Saúde do servidor e detecção automática de MySQL local
  async health(): Promise<ApiHealthStatus | null> {
    try {
      const healthUrl = apiConfig.baseUrl ? `${apiConfig.baseUrl}/health` : '/api/health';
      const response = await fetch(healthUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) return null;
      const data = await response.json();
      return data && typeof data === 'object' ? (data as ApiHealthStatus) : null;
    } catch {
      return null;
    }
  },

  // Autenticação contra MySQL local (scrypt + sessão Bearer em memória)
  auth: {
    async login(identifier: string, password: string): Promise<{ token: string; user: AuthUser }> {
      const res = await apiClient.post<{ token: string; user: AuthUser }>('/auth/login', {
        identifier,
        password
      });
      return res;
    },
    async logout(): Promise<void> {
      await apiClient.post('/auth/logout');
    },
    async forgotPassword(identifier: string): Promise<{
      success: boolean;
      expiresInMinutes: number;
      hasServerRecoveryKey: boolean;
      message: string;
    }> {
      return apiClient.post('/auth/forgot-password', { identifier });
    },
    async resetPassword(payload: {
      identifier: string;
      code?: string;
      recoveryKey?: string;
      newPassword: string;
    }): Promise<{ success: boolean; message: string }> {
      return apiClient.post('/auth/reset-password', payload);
    }
  },

  // Usuários de acesso do sistema (tabela auth_users)
  users: {
    async list(): Promise<AuthUser[]> {
      const res = await apiClient.get<unknown>('/usuarios');
      return unwrapListPayload<AuthUser>(res);
    },
    async create(payload: AuthUser): Promise<AuthUser> {
      const res = await apiClient.post<unknown>('/usuarios', payload);
      return unwrapItemPayload<AuthUser>(res, payload);
    },
    async update(id: string, payload: Partial<AuthUser>): Promise<AuthUser> {
      const res = await apiClient.put<unknown>(`/usuarios/${encodeId(id)}`, payload);
      return unwrapItemPayload<AuthUser>(res, payload as AuthUser);
    },
    async remove(id: string): Promise<void> {
      await apiClient.delete(`/usuarios/${encodeId(id)}`);
    }
  },

  // Armazenamento persistente em MySQL para catálogos, De-Para, histórico NF-e, auditoria e configurações auxiliares
  state: {
    async get<T>(key: AppStateStoreKey): Promise<T | null> {
      const res = await apiClient.get<{ key: string; data: T | null }>(`/estado/${encodeId(key)}`);
      if (res && typeof res === 'object' && 'data' in res) {
        return res.data ?? null;
      }
      return null;
    },
    async set(key: AppStateStoreKey, data: unknown): Promise<void> {
      await apiClient.put(`/estado/${encodeId(key)}`, { data });
    }
  }
};

// Cliente dedicado para endpoints de IA Gemini (/api/ai/*) — funciona com ou sem MySQL configurado
async function requestAiEndpoint<T>(
  path: string,
  method: 'GET' | 'POST',
  body?: unknown,
  timeoutMs = 45000
): Promise<T> {
  const base = apiConfig.baseUrl || '/api';
  const url = `${base}${path}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest'
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (runtimeApiToken) {
    headers['Authorization'] = `Bearer ${runtimeApiToken}`;
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { message: text };
      }
    }
    if (!response.ok) {
      const msg =
        parsed && typeof parsed === 'object' && 'message' in parsed && typeof (parsed as { message: unknown }).message === 'string'
          ? (parsed as { message: string }).message
          : `Erro ao consultar serviço de IA (HTTP ${response.status}).`;
      throw new ApiError({
        message: msg,
        status: response.status,
        code: `HTTP_${response.status}`,
        endpoint: path,
        method
      });
    }
    return parsed as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError({
        message: 'Tempo limite excedido ao aguardar resposta da IA Gemini.',
        status: 408,
        code: 'TIMEOUT',
        endpoint: path,
        method,
        isTimeout: true
      });
    }
    throw new ApiError({
      message: err instanceof Error ? err.message : 'Falha de conexão com a API de IA.',
      status: 0,
      code: 'NETWORK_ERROR',
      endpoint: path,
      method,
      isNetworkError: true
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

export interface AiEngineStatus {
  configured: boolean;
  provider: string;
  textModel: string;
  audioModel: string;
}

export const aiApi = {
  async status(): Promise<AiEngineStatus> {
    return requestAiEndpoint<AiEngineStatus>('/ai/status', 'GET', undefined, 10000);
  },
  async improveText(payload: {
    text: string;
    tone?: TextImprovementTone;
    companyName?: string;
    companyInstructions?: string;
    customerName?: string;
  }): Promise<{ improvedText: string; notes: string }> {
    return requestAiEndpoint('/ai/improve-text', 'POST', payload);
  },
  async suggestReply(payload: {
    messages: Array<{ sender: 'cliente' | 'atendente' | 'bot' | 'sistema'; text: string; timestamp?: string }>;
    customerName?: string;
    queueName?: string;
    companyName?: string;
    assistantName?: string;
    defaultTone?: string;
    companyInstructions?: string;
    serviceOrderContext?: string;
  }): Promise<{ reply: string; shortReply: string; intentSummary: string }> {
    return requestAiEndpoint('/ai/suggest-reply', 'POST', payload);
  },
  async osDiagnosis(payload: {
    orderCode?: string;
    clientName?: string;
    equipment: string;
    brandModel?: string;
    reportedIssue: string;
    technicalNotes?: string;
    companyName?: string;
    companyInstructions?: string;
  }): Promise<OsAiDiagnosisResult> {
    return requestAiEndpoint('/ai/os-diagnosis', 'POST', payload, 60000);
  },
  async transcribeAudio(payload: {
    audioBase64: string;
    mimeType: string;
    customerName?: string;
    companyName?: string;
    companyInstructions?: string;
    generateReply?: boolean;
  }): Promise<{ transcript: string; summary: string; suggestedReply: string }> {
    return requestAiEndpoint('/ai/transcribe-audio', 'POST', payload, 60000);
  },
  async routeIntent(payload: {
    message: string;
    queues: Array<{ id: string; name: string; department: string; keywords: string[]; description?: string }>;
    companyName?: string;
    companyInstructions?: string;
  }): Promise<{
    queueId: string;
    queueName: string;
    confidence: number;
    reason: string;
    suggestedReply: string;
  }> {
    return requestAiEndpoint('/ai/route-intent', 'POST', payload);
  }
};

export function createInitialResourceStates(): Record<ApiResourceKey, ResourceSyncState> {
  const empty = (): ResourceSyncState => ({
    status: 'idle',
    error: null,
    errorStatus: null,
    lastSyncedAt: null,
    itemCount: 0
  });

  return {
    serviceOrders: empty(),
    directSales: empty(),
    pdvSessions: empty(),
    pdvMovements: empty(),
    pdvReceipts: empty(),
    clients: empty(),
    products: empty(),
    stockMovements: empty(),
    generalExpenses: empty(),
    employees: empty()
  };
}
