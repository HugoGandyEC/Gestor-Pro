import * as XLSX from 'xlsx';
import type { Client, ClientAddress } from '../types';

export type ClientDuplicatePolicy = 'skip' | 'update' | 'allow';

export interface ParsedClientImportRow {
  rowNumber: number;
  client: Omit<Client, 'id' | 'createdAt'>;
  existingClientId?: string;
  isDuplicate: boolean;
}

export interface ParsedClientImportError {
  rowNumber: number;
  reason: string;
}

export interface ClientImportPreview {
  delimiter: string;
  hasHeader: boolean;
  headers: string[];
  validRows: ParsedClientImportRow[];
  duplicateRows: ParsedClientImportRow[];
  errors: ParsedClientImportError[];
}

export function normalizeHeaderText(raw: string): string {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeDigits(raw: string): string {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * Decodifica arquivos CSV/TXT detectando UTF-8 (com ou sem BOM) e fazendo
 * fallback automático para Windows-1252 (ANSI do Excel no Brasil) sem gerar caracteres quebrados.
 */
export async function decodeTextFileSmart(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return utf8.replace(/^\uFEFF/, '');
  } catch {
    const latin = new TextDecoder('windows-1252').decode(buffer);
    return latin.replace(/^\uFEFF/, '');
  }
}

/**
 * Converte arquivo Excel (.xlsx / .xls) ou texto delimitado (.csv / .txt) para texto CSV separado por ';'.
 */
export async function readSpreadsheetOrCsvToText(file: File): Promise<string> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'xlsx' || ext === 'xls') {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) return '';
    const sheet = workbook.Sheets[firstSheetName];
    return XLSX.utils.sheet_to_csv(sheet, { FS: ';' });
  }
  return decodeTextFileSmart(file);
}

/**
 * Detecta o delimitador predominante fora de aspas na linha de cabeçalho.
 */
export function detectDelimiter(line: string): string {
  const candidates = [';', ',', '\t', '|'];
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0, '|': 0 };
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch in counts) {
      counts[ch] += 1;
    }
  }

  let best = ';';
  let bestCount = 0;
  for (const cand of candidates) {
    if (counts[cand] > bestCount) {
      bestCount = counts[cand];
      best = cand;
    }
  }
  return best;
}

/**
 * Faz split RFC-4180 respeitando aspas duplas, vírgulas/ponto-e-vírgula dentro de aspas e aspas escapadas ("").
 */
export function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch === delimiter) {
      result.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  result.push(current.trim());

  if (delimiter === '|') {
    return result.filter((cell, idx, arr) => !(idx === 0 && cell === '') && !(idx === arr.length - 1 && cell === ''));
  }
  return result;
}

export function parseDelimitedTable(rawText: string): {
  delimiter: string;
  headers: string[];
  rows: Record<string, string>[];
  rawRows: string[][];
} {
  const cleaned = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = cleaned.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { delimiter: ';', headers: [], rows: [], rawRows: [] };
  }

  const delimiter = detectDelimiter(lines[0]);
  const rawRows = lines.map((line) => splitDelimitedLine(line, delimiter));
  const headers = rawRows[0].map((h, idx) => h || `Coluna_${idx + 1}`);
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < rawRows.length; i++) {
    const cols = rawRows[i];
    if (cols.every((c) => c === '')) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    rows.push(obj);
  }

  return { delimiter, headers, rows, rawRows };
}

type ClientColumnKey =
  | 'id'
  | 'name'
  | 'tradeName'
  | 'customerType'
  | 'document'
  | 'rgIe'
  | 'phone'
  | 'secondaryPhone'
  | 'email'
  | 'cep'
  | 'street'
  | 'number'
  | 'complement'
  | 'neighborhood'
  | 'city'
  | 'state'
  | 'notes';

function classifyHeaderColumn(rawHeader: string): ClientColumnKey | null {
  const h = normalizeHeaderText(rawHeader);
  if (!h) return null;

  if (h === 'id' || h === 'codigo' || h === 'cod') return 'id';
  if (h.includes('fantasia')) return 'tradeName';
  if (
    h.includes('tipo cliente') ||
    h === 'tipo' ||
    h.includes('perfil') ||
    h.includes('segmento') ||
    h.includes('varejo') ||
    h.includes('atacado')
  ) {
    return 'customerType';
  }
  if (
    h === 'nome' ||
    h.includes('razao social') ||
    h.includes('nome razao') ||
    h.includes('nome completo') ||
    (h.includes('cliente') && !h.includes('tipo') && !h.includes('cod') && !h.includes('id'))
  ) {
    return 'name';
  }
  if (h.includes('cpf') || h.includes('cnpj') || h.includes('documento') || h === 'doc') return 'document';
  if (h === 'rg' || h === 'ie' || h.includes('rg ie') || h.includes('inscricao')) return 'rgIe';
  if (h.includes('telefone 2') || h.includes('celular 2') || h.includes('secundario')) return 'secondaryPhone';
  if (h.includes('telefone') || h.includes('celular') || h.includes('whatsapp') || h.includes('fone') || h.includes('contato')) {
    return 'phone';
  }
  if (h.includes('mail')) return 'email';
  if (h === 'cep' || h.includes('codigo postal')) return 'cep';
  if (h === 'rua' || h.includes('logradouro') || h.includes('endereco') || h.includes('avenida')) return 'street';
  if (h === 'numero' || h === 'num' || h === 'nro' || h === 'n') return 'number';
  if (h.includes('complemento')) return 'complement';
  if (h.includes('bairro')) return 'neighborhood';
  if (h.includes('cidade') || h.includes('municipio')) return 'city';
  if (h === 'uf' || h === 'estado') return 'state';
  if (h.includes('observa') || h.includes('nota')) return 'notes';
  return null;
}

export function buildClientPayloadFromFields(fields: Partial<Record<ClientColumnKey, string>>): Omit<Client, 'id' | 'createdAt'> {
  const name = (fields.name || '').trim();
  const tradeName = (fields.tradeName || '').trim() || undefined;
  const document = (fields.document || '').trim();
  const docDigits = normalizeDigits(document);
  const personType: 'PF' | 'PJ' = docDigits.length === 14 ? 'PJ' : 'PF';

  const rawCustomerType = (fields.customerType || '').trim().toLowerCase();
  const customerType: 'varejo' | 'atacado' = rawCustomerType.includes('atacad') ? 'atacado' : 'varejo';

  const rgIe = (fields.rgIe || '').trim();
  const phone = (fields.phone || '').trim();
  const secondaryPhone = (fields.secondaryPhone || '').trim() || undefined;
  const email = (fields.email || '').trim();
  const cep = (fields.cep || '').trim();
  const street = (fields.street || '').trim();
  const number = (fields.number || '').trim();
  const complement = (fields.complement || '').trim() || undefined;
  const neighborhood = (fields.neighborhood || '').trim();
  const city = (fields.city || '').trim();
  const state = (fields.state || '').trim().toUpperCase().slice(0, 2);
  const notes = (fields.notes || '').trim() || undefined;

  const hasAddressData = Boolean(street || cep || city || neighborhood);
  const addresses: ClientAddress[] | undefined = hasAddressData
    ? [
        {
          id: `addr-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: personType === 'PJ' ? 'Sede Principal' : 'Residência',
          isDefault: true,
          cep,
          street,
          number,
          complement,
          neighborhood,
          city,
          state
        }
      ]
    : undefined;

  return {
    name,
    tradeName,
    personType,
    customerType,
    document,
    rg: personType === 'PF' && rgIe ? rgIe : undefined,
    stateRegistration: personType === 'PJ' && rgIe ? rgIe : undefined,
    phone,
    secondaryPhone,
    email,
    cep,
    street,
    number,
    neighborhood,
    city,
    state,
    notes,
    addresses
  };
}

/**
 * Analisa texto CSV/TSV de clientes com detecção automática de cabeçalhos,
 * compatibilidade total com o CSV exportado pelo FIRE GESTÃO e detecção de duplicados.
 */
export function parseClientsCsvPreview(
  csvContent: string,
  existingClients: Client[] = []
): ClientImportPreview {
  const table = parseDelimitedTable(csvContent);
  if (table.rawRows.length === 0) {
    return {
      delimiter: table.delimiter,
      hasHeader: false,
      headers: [],
      validRows: [],
      duplicateRows: [],
      errors: [{ rowNumber: 1, reason: 'O conteúdo está vazio.' }]
    };
  }

  const firstRow = table.rawRows[0];
  const headerMap: Partial<Record<number, ClientColumnKey>> = {};
  let recognizedHeaderCount = 0;

  firstRow.forEach((cell, idx) => {
    const key = classifyHeaderColumn(cell);
    if (key) {
      headerMap[idx] = key;
      recognizedHeaderCount += 1;
    }
  });

  const hasHeader = recognizedHeaderCount >= 1;
  const startRowIndex = hasHeader ? 1 : 0;

  // Fallback posicional caso o usuário cole linhas sem cabeçalho
  const positionalKeys: ClientColumnKey[] = [
    'name',
    'document',
    'phone',
    'email',
    'cep',
    'street',
    'number',
    'customerType',
    'neighborhood',
    'city',
    'state'
  ];

  // Índices de duplicidade (clientes já cadastrados + linhas já lidas no mesmo arquivo)
  const existingByDoc = new Map<string, string>();
  const existingByNamePhone = new Map<string, string>();

  existingClients.forEach((c) => {
    const d = normalizeDigits(c.document || '');
    if (d.length >= 11) existingByDoc.set(d, c.id);
    const key = `${normalizeHeaderText(c.name)}|${normalizeDigits(c.phone || '')}`;
    if (normalizeHeaderText(c.name)) existingByNamePhone.set(key, c.id);
  });

  const seenDocsInBatch = new Set<string>();
  const seenNamePhoneInBatch = new Set<string>();

  const validRows: ParsedClientImportRow[] = [];
  const duplicateRows: ParsedClientImportRow[] = [];
  const errors: ParsedClientImportError[] = [];

  for (let i = startRowIndex; i < table.rawRows.length; i++) {
    const cols = table.rawRows[i];
    const rowNumber = i + 1;
    if (cols.every((c) => c.trim() === '')) continue;

    const fields: Partial<Record<ClientColumnKey, string>> = {};
    cols.forEach((val, idx) => {
      const colKey = hasHeader ? headerMap[idx] : positionalKeys[idx];
      if (colKey && !fields[colKey]) {
        fields[colKey] = val;
      }
    });

    const payload = buildClientPayloadFromFields(fields);
    if (!payload.name) {
      errors.push({
        rowNumber,
        reason: 'Coluna Nome / Razão Social está vazia.'
      });
      continue;
    }

    const docDigits = normalizeDigits(payload.document || '');
    const namePhoneKey = `${normalizeHeaderText(payload.name)}|${normalizeDigits(payload.phone || '')}`;

    const matchedExistingId =
      (docDigits.length >= 11 ? existingByDoc.get(docDigits) : undefined) ||
      existingByNamePhone.get(namePhoneKey);

    const isDupInBatch =
      (docDigits.length >= 11 && seenDocsInBatch.has(docDigits)) ||
      seenNamePhoneInBatch.has(namePhoneKey);

    if (docDigits.length >= 11) seenDocsInBatch.add(docDigits);
    seenNamePhoneInBatch.add(namePhoneKey);

    const parsedRow: ParsedClientImportRow = {
      rowNumber,
      client: payload,
      existingClientId: matchedExistingId,
      isDuplicate: Boolean(matchedExistingId || isDupInBatch)
    };

    if (parsedRow.isDuplicate) {
      duplicateRows.push(parsedRow);
    } else {
      validRows.push(parsedRow);
    }
  }

  return {
    delimiter: table.delimiter,
    hasHeader,
    headers: hasHeader ? firstRow : positionalKeys.slice(0, firstRow.length),
    validRows,
    duplicateRows,
    errors
  };
}

export const CLIENT_CSV_TEMPLATE =
  '\uFEFFNome;Nome_Fantasia;Tipo_Cliente;CPF_CNPJ;RG_IE;Telefone;Email;CEP;Rua;Numero;Bairro;Cidade;Estado\n' +
  'Condomínio Solar das Águas;Solar das Águas;Varejo;33.444.555/0001-88;;(11) 94444-5555;contato@solardasaguas.com.br;04538-132;Rua Tabapuã;145;Itaim Bibi;São Paulo;SP\n' +
  'Indústria Química Alpha Ltda;Alpha Química;Atacado;55.666.777/0001-99;110.222.333.444;(11) 3211-9900;compras@alphasa.com.br;09015-000;Av. das Indústrias;800;Centro;Santo André;SP\n' +
  'João Pedro Almeida;;Varejo;123.456.789-00;12.345.678-9;(11) 98888-7777;joao.almeida@email.com;01452-002;Av. Faria Lima;2200;Jardim Paulistano;São Paulo;SP';
