import * as XLSX from 'xlsx';
import type { Product } from '../types';
import {
  decodeTextFileSmart,
  normalizeHeaderText,
  parseDelimitedTable,
} from './clientCsvImport';

export type ProductDuplicatePolicy = 'skip' | 'update' | 'allow';

export type DetectedProductFileKind =
  | 'nfe_xml'
  | 'xml_catalog'
  | 'spreadsheet'
  | 'delimited'
  | 'json'
  | 'sql'
  | 'pdf';

export const ACCEPTED_PRODUCT_IMPORT_EXTENSIONS =
  '.xml,.csv,.tsv,.xlsx,.xls,.xlsm,.xlsb,.ods,.txt,.json,.sql,.pdf';

export const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

export const PRODUCT_CSV_TEMPLATE = [
  'Codigo;Codigo_Barras;Nome;Marca;Categoria;Subcategoria;Preco_Custo;Preco_Varejo;Preco_Atacado;Estoque_Atual;Estoque_Minimo;Unidade;NCM;Descricao',
  'BOIL-500-AP;7898901234501;Reservatório Térmico Boiler 500L Alta Pressão;TermoMax;Reservatórios Térmicos;Boilers Inox 316;2450.00;3797.50;3307.50;6;2;UN;8419.19.10;Boiler inox 316 com isolamento térmico',
  'PLAC-SOL-2M;7898901234502;Coletor Solar Plano 2,0m² Vidro Temperado;HelioSol;Coletores Solares;Coletores Planos;620.00;961.00;837.00;18;4;UN;8419.19.10;Placa solar certificada INMETRO',
  'VAL-SEG-3B;7898901234503;Válvula de Segurança e Alívio 3/4 3 Bar;HidroPro;Conexões e Válvulas;Válvulas;48.50;75.20;65.50;35;10;PC;8481.40.00;Latão forjado alta temperatura',
].join('\n');

export interface ParsedProductRow {
  rowNumber: number;
  product: Omit<Product, 'id'>;
  existingProductId?: string;
  isDuplicate: boolean;
}

export interface ParsedProductError {
  rowNumber: number;
  reason: string;
}

export interface ProductImportParseResult {
  fileKind: DetectedProductFileKind;
  fileName: string;
  nfeRawXml?: string;
  headers: string[];
  rawRows: Record<string, unknown>[];
  validRows: ParsedProductRow[];
  duplicateRows: ParsedProductRow[];
  errors: ParsedProductError[];
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeRecord(obj: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!FORBIDDEN_KEYS.has(k)) {
      clean[k] = v;
    }
  }
  return clean;
}

export function parseBrNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (raw === null || raw === undefined) return 0;
  let s = String(raw)
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/[^0-9,.-]/g, '')
    .trim();
  if (!s) return 0;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    // Ex: 1.250,50 vs 1,250.50
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    s = s.replace(',', '.');
  }

  const parsed = Number.parseFloat(s);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isNFeXmlContent(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('<')) return false;
  return /<(?:[a-z0-9_]+:)?(?:nfeProc|NFe|infNFe)\b/i.test(trimmed) &&
    /<(?:[a-z0-9_]+:)?det\b/i.test(trimmed) &&
    /<(?:[a-z0-9_]+:)?prod\b/i.test(trimmed);
}

/**
 * Extrai linhas estruturadas de qualquer XML:
 * - Suporta NF-e SEFAZ (<det><prod>...)
 * - Suporta catálogos genéricos (<produtos><produto>..., <items><item>..., <rows><row>...)
 */
export function parseAnyXmlToTable(xmlString: string): {
  headers: string[];
  rows: Record<string, unknown>[];
  isNFe: boolean;
} {
  try {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlString, 'text/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
      return { headers: [], rows: [], isNFe: false };
    }

    const isNFe = isNFeXmlContent(xmlString);
    if (isNFe) {
      const detNodes = Array.from(xmlDoc.getElementsByTagName('det'));
      const headerSet = new Set<string>();
      const rows: Record<string, unknown>[] = [];
      for (const det of detNodes) {
        const prod = det.getElementsByTagName('prod')[0];
        if (!prod) continue;
        const row: Record<string, unknown> = {};
        for (const child of Array.from(prod.children)) {
          if (child.children.length === 0 && !FORBIDDEN_KEYS.has(child.localName)) {
            headerSet.add(child.localName);
            row[child.localName] = child.textContent?.trim() || '';
          }
        }
        if (Object.keys(row).length > 0) rows.push(row);
      }
      return { headers: Array.from(headerSet), rows, isNFe: true };
    }

    const root = xmlDoc.documentElement;
    if (!root) return { headers: [], rows: [], isNFe: false };

    // Procura o nível mais provável de registros repetidos (filhos diretos ou netos)
    const directChildren = Array.from(root.children);
    let candidateNodes = directChildren;
    if (directChildren.length === 1 && directChildren[0].children.length > 0) {
      candidateNodes = Array.from(directChildren[0].children);
    }

    const headerSet = new Set<string>();
    const rows: Record<string, unknown>[] = [];

    for (const node of candidateNodes) {
      const row: Record<string, unknown> = {};
      // Atributos do próprio nó (ex: <produto codigo="123" nome="..."/>)
      for (const attr of Array.from(node.attributes)) {
        if (!FORBIDDEN_KEYS.has(attr.name)) {
          headerSet.add(attr.name);
          row[attr.name] = attr.value.trim();
        }
      }
      // Subtags filhas
      for (const child of Array.from(node.children)) {
        if (!FORBIDDEN_KEYS.has(child.localName)) {
          headerSet.add(child.localName);
          row[child.localName] = child.textContent?.trim() || '';
        }
      }
      if (Object.keys(row).length > 0) rows.push(row);
    }

    return { headers: Array.from(headerSet), rows, isNFe: false };
  } catch {
    return { headers: [], rows: [], isNFe: false };
  }
}

/**
 * Faz parse de JSON de produtos ou backup completo do sistema.
 */
export function parseJsonToTable(jsonText: string): {
  headers: string[];
  rows: Record<string, unknown>[];
} {
  const parsed = JSON.parse(jsonText);
  let list: unknown[] = [];

  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidateKeys = [
      'products',
      'produtos',
      'items',
      'itens',
      'data',
      'records',
      'registros',
      'clients',
      'clientes',
      'suppliers',
      'fornecedores',
      'catalog',
      'estoque',
    ];
    for (const key of candidateKeys) {
      if (Array.isArray(obj[key])) {
        list = obj[key] as unknown[];
        break;
      }
    }
    // Se ainda não achou, tenta o primeiro array de objetos encontrado
    if (list.length === 0) {
      for (const val of Object.values(obj)) {
        if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'object' && val[0] !== null) {
          list = val;
          break;
        }
      }
    }
  }

  const headerSet = new Set<string>();
  const rows: Record<string, unknown>[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const clean = sanitizeRecord(item as Record<string, unknown>);
    const flatRow: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(clean)) {
      if (v === null || v === undefined) {
        flatRow[k] = '';
      } else if (typeof v === 'object') {
        flatRow[k] = JSON.stringify(v);
      } else {
        flatRow[k] = v;
      }
      headerSet.add(k);
    }
    if (Object.keys(flatRow).length > 0) rows.push(flatRow);
  }

  return { headers: Array.from(headerSet), rows };
}

/**
 * Parser SQL robusto para dumps INSERT INTO (...) VALUES (...), (...);
 * Respeita aspas simples/duplas e vírgulas dentro de textos.
 */
export function parseSqlDumpToTable(sql: string): {
  headers: string[];
  rows: Record<string, unknown>[];
} {
  const rows: Record<string, unknown>[] = [];
  let headers: string[] = [];

  const insertRegex = /INSERT\s+(?:IGNORE\s+)?INTO\s+[`"']?[\w.]+[`"']?\s*(?:\(([^)]+)\))?\s*VALUES\s*([\s\S]+?);/gi;
  let match: RegExpExecArray | null;

  while ((match = insertRegex.exec(sql)) !== null) {
    const explicitCols = match[1]
      ? match[1]
          .split(',')
          .map((c) => c.trim().replace(/[`"']/g, ''))
          .filter((c) => c && !FORBIDDEN_KEYS.has(c))
      : null;

    const valuesBlock = match[2];
    const tuples = extractSqlTuples(valuesBlock);

    for (const rawValues of tuples) {
      if (!headers.length) {
        headers = explicitCols || rawValues.map((_, i) => `Coluna_${i + 1}`);
      }
      const row: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        row[h] = rawValues[idx] ?? '';
      });
      rows.push(row);
    }
  }

  return { headers, rows };
}

function extractSqlTuples(valuesBlock: string): string[][] {
  const tuples: string[][] = [];
  let i = 0;
  const len = valuesBlock.length;

  while (i < len) {
    // Avança até '(' fora de aspas
    while (i < len && valuesBlock[i] !== '(') i++;
    if (i >= len) break;
    i++; // pula '('

    const values: string[] = [];
    let current = '';
    let inQuote: string | null = null;

    while (i < len) {
      const ch = valuesBlock[i];
      if (inQuote) {
        if (ch === '\\' && i + 1 < len) {
          current += valuesBlock[i + 1];
          i += 2;
          continue;
        }
        if (ch === inQuote) {
          if (valuesBlock[i + 1] === inQuote) {
            current += inQuote;
            i += 2;
            continue;
          }
          inQuote = null;
          i++;
          continue;
        }
        current += ch;
        i++;
      } else {
        if (ch === "'" || ch === '"') {
          inQuote = ch;
          i++;
        } else if (ch === ',') {
          values.push(normalizeSqlValue(current));
          current = '';
          i++;
        } else if (ch === ')') {
          values.push(normalizeSqlValue(current));
          i++;
          break;
        } else {
          current += ch;
          i++;
        }
      }
    }

    if (values.length > 0) tuples.push(values);
  }

  return tuples;
}

function normalizeSqlValue(raw: string): string {
  const trimmed = raw.trim();
  if (/^null$/i.test(trimmed)) return '';
  return trimmed;
}

/**
 * Extrai linhas legíveis de um PDF simples contendo texto ou tabelas.
 */
export async function parsePdfFileToTable(file: File): Promise<{
  headers: string[];
  rows: Record<string, unknown>[];
}> {
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const text = new TextDecoder('latin1').decode(bytes);

  const textBlocks: string[] = [];
  const streamRegex = /stream([\s\S]*?)endstream/gi;
  let streamMatch: RegExpExecArray | null;

  while ((streamMatch = streamRegex.exec(text)) !== null) {
    const rawStream = streamMatch[1];
    const textMatches = rawStream.match(/\(([^)]+)\)\s*(?:Tj|TJ|'|")/g);
    if (textMatches) {
      const line = textMatches.map((m) => m.replace(/^[(\s]+|[)\s\w]+$/g, '')).join(' ');
      if (line.trim().length > 3) textBlocks.push(line);
    }
  }

  if (textBlocks.length > 1) {
    const parsed = parseDelimitedTable(textBlocks.join('\n'));
    return { headers: parsed.headers, rows: parsed.rows };
  }

  const asciiMatches = text.match(/[A-Za-z0-9À-ÿ\s,;.@\-_/()]{4,}/g) || [];
  const cleanLines = asciiMatches.filter((l) => l.trim().length > 8);
  const parsed = parseDelimitedTable(cleanLines.join('\n'));
  return { headers: parsed.headers, rows: parsed.rows };
}

type ProductFieldKey =
  | 'code'
  | 'barcode'
  | 'name'
  | 'brand'
  | 'category'
  | 'subcategory'
  | 'costPrice'
  | 'retailPrice'
  | 'wholesalePrice'
  | 'currentStock'
  | 'minStock'
  | 'unit'
  | 'ncm'
  | 'description';

export function autoDetectProductColumnMap(headers: string[]): Partial<Record<ProductFieldKey, string>> {
  const map: Partial<Record<ProductFieldKey, string>> = {};
  const entries = headers.map((h) => ({ raw: h, norm: normalizeHeaderText(h).replace(/\s+/g, '') }));

  const matchFirst = (predicate: (norm: string) => boolean): string | undefined => {
    const found = entries.find((e) => predicate(e.norm));
    return found?.raw;
  };

  map.code = matchFirst(
    (n) =>
      n === 'code' ||
      n === 'codigo' ||
      n === 'cod' ||
      n === 'sku' ||
      n === 'cprod' ||
      n === 'referencia' ||
      n === 'ref' ||
      n === 'codigoproduto' ||
      n === 'codigosku'
  );

  map.barcode = matchFirst(
    (n) =>
      n === 'barcode' ||
      n === 'ean' ||
      n === 'ean13' ||
      n === 'gtin' ||
      n === 'cean' ||
      n === 'ceantrib' ||
      n.includes('barras') ||
      n.includes('codigodebarras')
  );

  map.name = matchFirst(
    (n) =>
      n === 'name' ||
      n === 'nome' ||
      n === 'produto' ||
      n === 'nomedoproduto' ||
      n === 'nomeproduto' ||
      n === 'xprod' ||
      n === 'titulo' ||
      n === 'item' ||
      (n === 'descricao' && !entries.some((e) => e.norm === 'nome' || e.norm === 'produto' || e.norm === 'name'))
  );

  map.brand = matchFirst((n) => n === 'brand' || n === 'marca' || n.includes('fabricante'));
  map.subcategory = matchFirst((n) => n === 'subcategory' || n.includes('subcategoria') || n.includes('subgrupo'));
  map.category = matchFirst(
    (n) =>
      n === 'category' ||
      n === 'categoria' ||
      n === 'grupo' ||
      n === 'departamento' ||
      n === 'linha' ||
      n === 'secao'
  );

  map.costPrice = matchFirst(
    (n) =>
      n === 'costprice' ||
      n === 'vuncom' ||
      n === 'custo' ||
      n.includes('precocusto') ||
      n.includes('precodecusto') ||
      n.includes('valorcusto') ||
      n.includes('compra')
  );

  map.wholesalePrice = matchFirst(
    (n) => n === 'wholesaleprice' || n.includes('atacado') || n.includes('revenda')
  );

  map.retailPrice = matchFirst(
    (n) =>
      n === 'retailprice' ||
      n.includes('varejo') ||
      n.includes('precovenda') ||
      n.includes('precodevenda') ||
      n === 'venda' ||
      n === 'preco' ||
      n === 'valor' ||
      n === 'valorvenda'
  );

  map.minStock = matchFirst(
    (n) => n === 'minstock' || n.includes('estoquemin') || n.includes('qtdmin') || n.includes('minimo')
  );

  map.currentStock = matchFirst(
    (n) =>
      n === 'currentstock' ||
      n === 'qcom' ||
      n === 'estoque' ||
      n === 'estoqueatual' ||
      n === 'saldo' ||
      n === 'quantidade' ||
      n === 'qtd' ||
      n === 'qtde'
  );

  map.unit = matchFirst(
    (n) => n === 'unit' || n === 'ucom' || n === 'un' || n === 'unid' || n === 'unidade' || n === 'medida'
  );

  map.ncm = matchFirst((n) => n === 'ncm' || n === 'codigoncm');
  map.description = matchFirst(
    (n) =>
      (n === 'description' || n === 'descricao' || n === 'obs' || n === 'observacao' || n === 'detalhes') &&
      eNotEqual(n, map.name)
  );

  return map;
}

function eNotEqual(norm: string, mappedRaw?: string): boolean {
  if (!mappedRaw) return true;
  return normalizeHeaderText(mappedRaw).replace(/\s+/g, '') !== norm;
}

export function buildProductPreviewFromRows(
  headers: string[],
  rawRows: Record<string, unknown>[],
  existingProducts: Product[],
  options?: { autoCalculateMargins?: boolean; retailMarginPct?: number; wholesaleMarginPct?: number }
): {
  validRows: ParsedProductRow[];
  duplicateRows: ParsedProductRow[];
  errors: ParsedProductError[];
} {
  const autoCalc = options?.autoCalculateMargins ?? true;
  const retailMargin = options?.retailMarginPct ?? 55;
  const wholesaleMargin = options?.wholesaleMarginPct ?? 35;

  const colMap = autoDetectProductColumnMap(headers);

  const byCode = new Map<string, Product>();
  const byBarcode = new Map<string, Product>();
  const byName = new Map<string, Product>();

  for (const p of existingProducts) {
    const codeKey = (p.code || '').trim().toLowerCase();
    if (codeKey) byCode.set(codeKey, p);
    const barKey = (p.barcode || '').trim().replace(/\D/g, '');
    if (barKey.length >= 8) byBarcode.set(barKey, p);
    const nameKey = (p.name || '').trim().toLowerCase();
    if (nameKey) byName.set(nameKey, p);
  }

  const validRows: ParsedProductRow[] = [];
  const duplicateRows: ParsedProductRow[] = [];
  const errors: ParsedProductError[] = [];

  const seenInBatch = new Set<string>();

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const readStr = (field: ProductFieldKey): string => {
      const col = colMap[field];
      if (!col) return '';
      const val = raw[col];
      return val === null || val === undefined ? '' : String(val).trim();
    };

    const name = readStr('name');
    if (!name) {
      errors.push({
        rowNumber,
        reason: 'Nome do produto ausente ou em branco.',
      });
      return;
    }

    const rawCode = readStr('code');
    const code = rawCode || `PRD-${String(idx + 1).padStart(4, '0')}`;
    const rawBarcode = readStr('barcode');
    const barcode =
      rawBarcode && rawBarcode.toUpperCase() !== 'SEM GTIN' ? rawBarcode : undefined;

    const costPrice = Math.max(0, Number(parseBrNumber(colMap.costPrice ? raw[colMap.costPrice] : 0).toFixed(2)));
    let retailPrice = Math.max(0, Number(parseBrNumber(colMap.retailPrice ? raw[colMap.retailPrice] : 0).toFixed(2)));
    let wholesalePrice = Math.max(
      0,
      Number(parseBrNumber(colMap.wholesalePrice ? raw[colMap.wholesalePrice] : 0).toFixed(2))
    );

    if (autoCalc && costPrice > 0) {
      if (retailPrice <= 0) {
        retailPrice = Number((costPrice * (1 + retailMargin / 100)).toFixed(2));
      }
      if (wholesalePrice <= 0) {
        wholesalePrice = Number((costPrice * (1 + wholesaleMargin / 100)).toFixed(2));
      }
    } else if (wholesalePrice <= 0 && retailPrice > 0) {
      wholesalePrice = Number((retailPrice * 0.85).toFixed(2));
    }

    const currentStock = Math.max(
      0,
      Math.round(parseBrNumber(colMap.currentStock ? raw[colMap.currentStock] : 0))
    );
    const minStockRaw = colMap.minStock ? parseBrNumber(raw[colMap.minStock]) : 2;
    const minStock = Math.max(0, Math.round(minStockRaw || 2));

    const unit = (readStr('unit') || 'UN').toUpperCase().slice(0, 10);
    const category = readStr('category') || 'Geral';
    const subcategory = readStr('subcategory') || undefined;
    const brand = readStr('brand') || undefined;
    const ncm = readStr('ncm') || '0000.00.00';
    const description = readStr('description') || undefined;

    const productData: Omit<Product, 'id'> = {
      code,
      barcode,
      name,
      brand,
      category,
      subcategory,
      costPrice,
      retailPrice,
      wholesalePrice,
      currentStock,
      minStock,
      unit,
      ncm,
      description,
      icmsRate: 18,
      pisRate: 1.65,
      cofinsRate: 7.6,
    };

    const codeKey = code.toLowerCase();
    const barKey = (barcode || '').replace(/\D/g, '');
    const nameKey = name.toLowerCase();

    const matchedExisting =
      (rawCode ? byCode.get(codeKey) : undefined) ||
      (barKey.length >= 8 ? byBarcode.get(barKey) : undefined) ||
      byName.get(nameKey);

    const batchKey = rawCode ? `code:${codeKey}` : barKey.length >= 8 ? `bar:${barKey}` : `name:${nameKey}`;
    const isDuplicateInBatch = seenInBatch.has(batchKey);
    seenInBatch.add(batchKey);

    if (matchedExisting || isDuplicateInBatch) {
      duplicateRows.push({
        rowNumber,
        product: productData,
        existingProductId: matchedExisting?.id,
        isDuplicate: true,
      });
    } else {
      validRows.push({
        rowNumber,
        product: productData,
        isDuplicate: false,
      });
    }
  });

  return { validRows, duplicateRows, errors };
}

/**
 * Lê qualquer arquivo válido de importação de produtos:
 * .xml (NF-e SEFAZ ou catálogo XML), .xlsx, .xls, .xlsm, .xlsb, .ods, .csv, .tsv, .txt, .json, .sql, .pdf
 */
export async function parseProductImportFile(
  file: File,
  existingProducts: Product[],
  options?: { autoCalculateMargins?: boolean }
): Promise<ProductImportParseResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('Arquivo muito grande (máximo permitido: 20 MB).');
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();

  // 1. Planilhas binárias (Excel .xlsx/.xls/.xlsm/.xlsb e OpenDocument .ods)
  if (['xlsx', 'xls', 'xlsm', 'xlsb', 'ods'].includes(ext)) {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error('A planilha selecionada não possui nenhuma aba legível.');
    }
    const worksheet = workbook.Sheets[firstSheetName];
    const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });
    if (jsonRows.length === 0) {
      throw new Error('A planilha selecionada está vazia.');
    }
    const headers = Object.keys(jsonRows[0]).filter((h) => !FORBIDDEN_KEYS.has(h));
    const cleanRows = jsonRows.map((r) => sanitizeRecord(r));
    const preview = buildProductPreviewFromRows(headers, cleanRows, existingProducts, options);
    return {
      fileKind: 'spreadsheet',
      fileName: file.name,
      headers,
      rawRows: cleanRows,
      ...preview,
    };
  }

  // 2. PDF
  if (ext === 'pdf') {
    const { headers, rows } = await parsePdfFileToTable(file);
    const preview = buildProductPreviewFromRows(headers, rows, existingProducts, options);
    return {
      fileKind: 'pdf',
      fileName: file.name,
      headers,
      rawRows: rows,
      ...preview,
    };
  }

  // Demais formatos são baseados em texto (decodificação inteligente UTF-8 / Windows-1252)
  const text = await decodeTextFileSmart(file);
  if (!text.trim()) {
    throw new Error('O arquivo selecionado está vazio.');
  }

  // 3. XML (NF-e SEFAZ ou Catálogo XML)
  if (ext === 'xml' || text.trim().startsWith('<')) {
    if (isNFeXmlContent(text)) {
      const { headers, rows } = parseAnyXmlToTable(text);
      const preview = buildProductPreviewFromRows(headers, rows, existingProducts, options);
      return {
        fileKind: 'nfe_xml',
        fileName: file.name,
        nfeRawXml: text,
        headers,
        rawRows: rows,
        ...preview,
      };
    }
    const { headers, rows } = parseAnyXmlToTable(text);
    const preview = buildProductPreviewFromRows(headers, rows, existingProducts, options);
    return {
      fileKind: 'xml_catalog',
      fileName: file.name,
      headers,
      rawRows: rows,
      ...preview,
    };
  }

  // 4. JSON
  if (ext === 'json' || text.trim().startsWith('[') || text.trim().startsWith('{')) {
    const { headers, rows } = parseJsonToTable(text);
    const preview = buildProductPreviewFromRows(headers, rows, existingProducts, options);
    return {
      fileKind: 'json',
      fileName: file.name,
      headers,
      rawRows: rows,
      ...preview,
    };
  }

  // 5. SQL Dump
  if (ext === 'sql' || /INSERT\s+(?:IGNORE\s+)?INTO\s+/i.test(text)) {
    const { headers, rows } = parseSqlDumpToTable(text);
    const preview = buildProductPreviewFromRows(headers, rows, existingProducts, options);
    return {
      fileKind: 'sql',
      fileName: file.name,
      headers,
      rawRows: rows,
      ...preview,
    };
  }

  // 6. CSV / TSV / TXT (padrão delimitado)
  const parsed = parseDelimitedTable(text);
  const preview = buildProductPreviewFromRows(parsed.headers, parsed.rows, existingProducts, options);
  return {
    fileKind: 'delimited',
    fileName: file.name,
    headers: parsed.headers,
    rawRows: parsed.rows,
    ...preview,
  };
}

/**
 * Gera e faz download de uma planilha Excel (.xlsx) modelo pronta para importação de produtos.
 */
export function downloadProductExcelTemplate(): void {
  const sampleRows = [
    {
      Codigo: 'BOIL-500-AP',
      Codigo_Barras: '7898901234501',
      Nome: 'Reservatório Térmico Boiler 500L Alta Pressão',
      Marca: 'TermoMax',
      Categoria: 'Reservatórios Térmicos',
      Subcategoria: 'Boilers Inox 316',
      Preco_Custo: 2450.0,
      Preco_Varejo: 3797.5,
      Preco_Atacado: 3307.5,
      Estoque_Atual: 6,
      Estoque_Minimo: 2,
      Unidade: 'UN',
      NCM: '8419.19.10',
      Descricao: 'Boiler inox 316 com isolamento térmico',
    },
    {
      Codigo: 'PLAC-SOL-2M',
      Codigo_Barras: '7898901234502',
      Nome: 'Coletor Solar Plano 2,0m² Vidro Temperado',
      Marca: 'HelioSol',
      Categoria: 'Coletores Solares',
      Subcategoria: 'Coletores Planos',
      Preco_Custo: 620.0,
      Preco_Varejo: 961.0,
      Preco_Atacado: 837.0,
      Estoque_Atual: 18,
      Estoque_Minimo: 4,
      Unidade: 'UN',
      NCM: '8419.19.10',
      Descricao: 'Placa solar certificada INMETRO',
    },
  ];
  const worksheet = XLSX.utils.json_to_sheet(sampleRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Produtos');
  XLSX.writeFile(workbook, 'modelo_importacao_produtos.xlsx');
}
