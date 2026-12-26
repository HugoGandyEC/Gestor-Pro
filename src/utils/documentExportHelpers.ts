import { DirectSale, PaymentReceipt, ServiceOrder } from '../types';

export const DEFAULT_APP_DOCUMENT_TITLE =
  'FIRE GESTÃO - Sistema de Ordens de Serviço, PDV, Vendas e Financeiro';

let restoreTitleTimer: number | null = null;
let savedBaseDocumentTitle: string | null = null;

/**
 * Remove caracteres inválidos para nomes de arquivos no Windows/macOS/Linux
 * mantendo letras, números, hífens e underscores legíveis.
 */
export function sanitizeFileNameSegment(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '');
}

/**
 * Monta um nome de documento/arquivo limpo sem duplicar prefixos já presentes no código.
 * Exemplos:
 *  - ('OS', '2025020328') -> 'OS-2025020328'
 *  - ('OS', 'OS-2026-001') -> 'OS-2026-001'
 *  - ('Orcamento', 'ORC-501') -> 'ORC-501'
 *  - ('Venda', 'VD-1001') -> 'Venda-VD-1001'
 */
export function buildDocumentFileName(prefix: string, code?: string | null, extra?: string): string {
  const cleanPrefix = sanitizeFileNameSegment(prefix);
  const cleanCode = sanitizeFileNameSegment(code);
  const cleanExtra = sanitizeFileNameSegment(extra);

  let base = '';
  if (cleanCode) {
    const upperCode = cleanCode.toUpperCase();
    const upperPrefix = cleanPrefix.toUpperCase();
    const alreadyPrefixed =
      (upperPrefix && upperCode.startsWith(`${upperPrefix}-`)) ||
      (upperPrefix && upperCode.startsWith(`${upperPrefix}_`)) ||
      (upperPrefix === 'OS' && (upperCode.startsWith('OS-') || upperCode.startsWith('OS_'))) ||
      (upperPrefix === 'ORCAMENTO' && (upperCode.startsWith('ORC-') || upperCode.startsWith('ORC_'))) ||
      (upperPrefix === 'VENDA' && (upperCode.startsWith('VENDA-') || upperCode.startsWith('VENDA_'))) ||
      (upperPrefix === 'RECIBO' && (upperCode.startsWith('RECIBO-') || upperCode.startsWith('RECIBO_')));

    base = alreadyPrefixed || !cleanPrefix ? cleanCode : `${cleanPrefix}-${cleanCode}`;
  } else {
    base = cleanPrefix || 'Documento';
  }

  return cleanExtra ? `${base}-${cleanExtra}` : base;
}

export function getServiceOrderDocumentName(
  os: Pick<ServiceOrder, 'code' | 'type' | 'status'>,
  includeWarranty = false
): string {
  const isBudget =
    os.type === 'orcamento' ||
    String(os.code || '').toUpperCase().startsWith('ORC');
  const prefix = isBudget ? 'Orcamento' : 'OS';
  return buildDocumentFileName(prefix, os.code, includeWarranty ? 'Garantia' : undefined);
}

export function getSaleDocumentName(sale: Pick<DirectSale, 'code'>): string {
  return buildDocumentFileName('Venda', sale.code);
}

export function getReceiptDocumentName(
  receipt: Pick<PaymentReceipt, 'receiptNumber' | 'sourceCode' | 'sourceType'>,
  format: 'a4' | 'thermal' = 'a4'
): string {
  const prefix = format === 'thermal' ? 'Recibo-80mm' : 'Recibo';
  const sourceLabel = receipt.sourceCode
    ? buildDocumentFileName(receipt.sourceType === 'os' ? 'OS' : 'Venda', receipt.sourceCode)
    : undefined;
  return buildDocumentFileName(prefix, receipt.receiptNumber, sourceLabel);
}

/**
 * Define temporariamente `document.title` com o número oficial do documento antes de acionar
 * `window.print()`, garantindo que "Salvar como PDF" sugira automaticamente o número correto.
 */
export function printWithDocumentTitle(docTitle: string, delayMs = 100): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (restoreTitleTimer !== null) {
    window.clearTimeout(restoreTitleTimer);
    restoreTitleTimer = null;
  }

  if (savedBaseDocumentTitle === null) {
    savedBaseDocumentTitle = document.title || DEFAULT_APP_DOCUMENT_TITLE;
  }

  const safeTitle = sanitizeFileNameSegment(docTitle) || 'Documento';
  document.title = safeTitle;

  const restoreTitle = () => {
    window.removeEventListener('afterprint', restoreTitle);
    if (restoreTitleTimer !== null) {
      window.clearTimeout(restoreTitleTimer);
      restoreTitleTimer = null;
    }
    if (savedBaseDocumentTitle !== null) {
      document.title = savedBaseDocumentTitle;
      savedBaseDocumentTitle = null;
    }
  };

  window.addEventListener('afterprint', restoreTitle);

  window.setTimeout(() => {
    window.print();
    restoreTitleTimer = window.setTimeout(restoreTitle, 3000);
  }, delayMs);
}
