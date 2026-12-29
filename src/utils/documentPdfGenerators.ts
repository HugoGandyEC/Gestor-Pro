import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CashRegisterMovement,
  CompanySettings,
  DirectSale,
  EmployeeProfitabilityReport,
  PaymentMethod,
  ServiceOrder,
  ServiceOrderClientMaterialList,
  Vehicle,
  WarrantyPolicy
} from '../types';
import {
  buildCompanyCnpjPixBrCode,
  calculateServiceOrderFinancials,
  generatePixQrDataUrl,
  resolveServiceOrderWarrantyTerm
} from './pixBrCode';
import {
  buildDocumentFileName,
  getSaleDocumentName,
  getServiceOrderDocumentName
} from './documentExportHelpers';

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Cartão de Crédito',
  cartao_debito: 'Cartão de Débito',
  boleto: 'Boleto Bancário',
  faturado_30d: 'Faturado 30d'
};

function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(Number(value || 0));
}

function formatDateBR(dateStr?: string): string {
  if (!dateStr) return '-';
  const clean = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
    const [y, m, d] = clean.slice(0, 10).split('-');
    return `${d}/${m}/${y}`;
  }
  const dt = new Date(clean);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toLocaleDateString('pt-BR');
  }
  return clean;
}

function formatDateTimeBR(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

async function resolveImageDataUrl(src?: string): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('data:image/')) return src;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>(resolve => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function detectJsPdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.includes('image/png')) return 'PNG';
  if (dataUrl.includes('image/webp')) return 'WEBP';
  return 'JPEG';
}

function buildCompanyLines(company: CompanySettings) {
  const displayName = company.tradeName || company.companyName || 'FIRE GESTÃO';
  const addressLine = [
    [company.street, company.number].filter(Boolean).join(', '),
    company.neighborhood,
    company.city ? `${company.city} / ${company.state || ''}` : ''
  ]
    .filter(Boolean)
    .join(' - ');
  const contactLine = [
    company.phone ? `Tel: ${company.phone}` : '',
    company.email ? `E-mail: ${company.email}` : '',
    company.cnpj ? `CNPJ: ${company.cnpj}` : ''
  ]
    .filter(Boolean)
    .join(' | ');
  return { displayName, addressLine, contactLine };
}

function drawStandardHeader(params: {
  doc: jsPDF;
  company: CompanySettings;
  logoDataUrl: string | null;
  badgeLabel: string;
  docNumberLine: string;
  subLabel: string;
  marginX: number;
  startY: number;
}): number {
  const { doc, company, logoDataUrl, badgeLabel, docNumberLine, subLabel, marginX, startY } = params;
  const pageWidth = doc.internal.pageSize.getWidth();
  const { displayName, addressLine, contactLine } = buildCompanyLines(company);

  const boxWidth = 56;
  const boxX = pageWidth - marginX - boxWidth;
  let textX = marginX;

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, detectJsPdfImageFormat(logoDataUrl), marginX, startY, 17, 17);
      textX = marginX + 20;
    } catch {
      textX = marginX;
    }
  }

  const maxInfoWidth = boxX - textX - 4;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(displayName.toUpperCase().slice(0, 38), textX, startY + 4.8);

  let infoY = startY + 9;
  doc.setFontSize(7.5);
  if (company.companyName && company.companyName !== displayName) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text(doc.splitTextToSize(company.companyName.toUpperCase(), maxInfoWidth)[0] || '', textX, infoY);
    infoY += 3.6;
  }
  if (addressLine) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(doc.splitTextToSize(addressLine, maxInfoWidth)[0] || '', textX, infoY);
    infoY += 3.6;
  }
  if (contactLine) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(doc.splitTextToSize(contactLine, maxInfoWidth)[0] || '', textX, infoY);
    infoY += 3.6;
  }

  // Right Number Box
  const boxHeight = 20;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.55);
  doc.roundedRect(boxX, startY, boxWidth, boxHeight, 1.5, 1.5, 'S');
  doc.setFillColor(15, 23, 42);
  doc.rect(boxX, startY, boxWidth, 5.8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text(badgeLabel.toUpperCase(), boxX + boxWidth / 2, startY + 4, { align: 'center' });

  doc.setTextColor(15, 23, 42);
  doc.setFont('courier', 'bold');
  doc.setFontSize(11);
  doc.text(docNumberLine, boxX + boxWidth / 2, startY + 12.2, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text(subLabel.toUpperCase().slice(0, 32), boxX + boxWidth / 2, startY + 17.4, { align: 'center' });

  const bottomY = Math.max(startY + boxHeight, infoY) + 2.5;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(marginX, bottomY, pageWidth - marginX, bottomY);
  return bottomY + 4;
}

/**
 * Gera e baixa o PDF oficial A4 de uma Ordem de Serviço ou Orçamento com seu respectivo número.
 */
export async function downloadServiceOrderPdf(params: {
  os: ServiceOrder;
  company: CompanySettings;
  technicianName?: string;
  paidFromReceipts?: number;
  warrantyPolicies: WarrantyPolicy[];
  includeWarranty?: boolean;
}): Promise<void> {
  const {
    os,
    company,
    technicianName = 'Equipe Técnica',
    paidFromReceipts = 0,
    warrantyPolicies,
    includeWarranty = false
  } = params;

  const financials = calculateServiceOrderFinancials(os, paidFromReceipts);
  const {
    partsTotal,
    servicesTotal,
    visitFee,
    discount,
    grandTotal,
    totalPaid,
    remainingBalance,
    hasDefinedValue,
    isFullyPaid
  } = financials;

  const pixInfo = buildCompanyCnpjPixBrCode({
    company,
    amount: hasDefinedValue && !isFullyPaid ? remainingBalance : null,
    txidSource: os.code
  });
  const [logoDataUrl, pixQrPng] = await Promise.all([
    resolveImageDataUrl(company.logoUrl),
    !isFullyPaid && pixInfo.hasValidPixKey ? generatePixQrDataUrl(pixInfo.payload, 260) : Promise.resolve('')
  ]);

  const warrantyInfo = resolveServiceOrderWarrantyTerm(os, warrantyPolicies, company);
  const shouldRenderWarrantyPage = Boolean(includeWarranty && warrantyInfo.canGenerateWarrantyTerm);

  const activeParts = (os.parts || []).filter(p => p.name && p.name.trim() !== '');
  const activeServices = (os.services || []).filter(s => s.name && s.name.trim() !== '');

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;

  const mainBadge =
    os.status === 'orcamento_aberto' || os.status === 'aguardando_aprovacao'
      ? 'ORÇAMENTO & PROPOSTA'
      : 'ORDEM DE SERVIÇO';

  let cursorY = drawStandardHeader({
    doc,
    company,
    logoDataUrl,
    badgeLabel: mainBadge,
    docNumberLine: `OS Nº ${os.code}`,
    subLabel: `Emissão: ${formatDateBR(os.openDate)}`,
    marginX,
    startY: 10
  });

  // ===== 2-COLUMN CARDS: CLIENTE & PRAZOS =====
  const colGap = 4;
  const colW = (contentWidth - colGap) / 2;
  const cardTop = cursorY;
  const cardHeight = 28;

  const addressParts = (os.clientAddress || '').split(' - ');
  const streetPart = addressParts[0] || os.clientAddress || '-';
  const cityStatePart =
    addressParts[1] || (company.city ? `${company.city} / ${company.state || ''}` : '-');

  const drawInfoCard = (x: number, y: number, w: number, h: number, title: string, lines: Array<[string, string]>) => {
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, w, h, 1, 1, 'S');
    doc.setFillColor(238, 243, 248);
    doc.rect(x, y, w, 5.5, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.line(x, y + 5.5, x + w, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);
    doc.text(title, x + 2.5, y + 3.9);

    let ly = y + 9.5;
    doc.setFontSize(7.6);
    lines.forEach(([label, val]) => {
      if (ly > y + h - 1.5) return;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(51, 65, 85);
      doc.text(label, x + 2.5, ly);
      const labelW = doc.getTextWidth(label) + 1;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      const clipped = doc.splitTextToSize(val || '-', w - labelW - 5)[0] || '-';
      doc.text(clipped, x + 2.5 + labelW, ly);
      ly += 4.3;
    });
  };

  drawInfoCard(marginX, cardTop, colW, cardHeight, 'DADOS DO CLIENTE', [
    ['NOME:', (os.clientName || '-').toUpperCase()],
    ['CPF/CNPJ:', `${os.clientDocument || '-'}   TEL: ${os.clientPhone || '-'}`],
    ['END.:', streetPart],
    ['CIDADE:', cityStatePart]
  ]);

  drawInfoCard(marginX + colW + colGap, cardTop, colW, cardHeight, 'PRAZOS E RESPONSÁVEL', [
    ['ENTRADA:', `${formatDateBR(os.openDate)}   PREVISÃO: ${formatDateBR(os.forecastDate)}`],
    ['ENTREGA:', `${os.completionDate ? formatDateBR(os.completionDate) : 'Em andamento'}   GARANTIA: ${os.warrantyPeriodDays || 0} Dias`],
    ['TÉCNICO:', technicianName.toUpperCase()],
    ['CONTRATO:', os.contractReference || '-']
  ]);

  cursorY = cardTop + cardHeight + 4;

  // ===== EQUIPAMENTO E DIAGNÓSTICO =====
  const equipSummary = [
    os.equipmentType || 'Equipamento / Estrutura atendida',
    os.equipmentModel ? `Modelo: ${os.equipmentModel}` : '',
    os.equipmentSerial ? `S/N: ${os.equipmentSerial}` : '',
    os.equipmentYear ? `Ano: ${os.equipmentYear}` : ''
  ]
    .filter(Boolean)
    .join(' · ');

  const descLines = doc.splitTextToSize(os.description || 'Manutenção / Serviço Técnico', contentWidth - 6);
  const diagHeight = Math.max(18, 12.5 + descLines.length * 3.8);

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, cursorY, contentWidth, diagHeight, 1, 1, 'S');
  doc.setFillColor(238, 243, 248);
  doc.rect(marginX, cursorY, contentWidth, 5.5, 'F');
  doc.line(marginX, cursorY + 5.5, marginX + contentWidth, cursorY + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);
  doc.text('EQUIPAMENTO E DIAGNÓSTICO / DESCRIÇÃO DOS SERVIÇOS', marginX + 2.5, cursorY + 3.9);

  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text(doc.splitTextToSize(`EQUIPAMENTO: ${equipSummary}`, contentWidth - 5)[0] || '', marginX + 2.5, cursorY + 9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(descLines, marginX + 2.5, cursorY + 13.8);

  cursorY += diagHeight + 4;

  // ===== PEÇAS / PRODUTOS =====
  if (activeParts.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['PEÇAS / PRODUTOS', 'QTD', 'UNITÁRIO', 'TOTAL']],
      body: activeParts.map(p => [
        p.name,
        `${Number(p.quantity || 1).toFixed(2)} ${p.unit || 'UN'}`,
        formatBRL(Number(p.price || 0)),
        formatBRL(Number(p.price || 0) * Number(p.quantity || 1))
      ]),
      styles: { fontSize: 7.8, cellPadding: 2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [238, 243, 248], textColor: [30, 41, 59], fontStyle: 'bold' },
      columnStyles: {
        1: { halign: 'center', cellWidth: 22 },
        2: { halign: 'right', cellWidth: 26 },
        3: { halign: 'right', cellWidth: 26, fontStyle: 'bold' }
      },
      theme: 'grid'
    });
    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 4;
  }

  // ===== MÃO DE OBRA (SERVIÇOS) =====
  if (activeServices.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['MÃO DE OBRA / SERVIÇOS EXECUTADOS', 'HORAS / QTD', 'TOTAL']],
      body: activeServices.map(s => [
        s.name,
        Number(s.hours || 1).toFixed(2),
        formatBRL(Number(s.price || 0))
      ]),
      styles: { fontSize: 7.8, cellPadding: 2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [238, 243, 248], textColor: [30, 41, 59], fontStyle: 'bold' },
      columnStyles: {
        1: { halign: 'center', cellWidth: 24 },
        2: { halign: 'right', cellWidth: 28, fontStyle: 'bold' }
      },
      theme: 'grid'
    });
    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 4;
  }

  // Ensure space for Financial Summary + PIX block + Signatures (~88mm)
  if (cursorY > pageHeight - 88) {
    doc.addPage();
    cursorY = 12;
  }

  // ===== 2-COLUMN: RESUMO FINANCEIRO + PAGUE VIA PIX =====
  const finBlockTop = cursorY;
  const finBlockHeight = 60;

  // Left: Financial Summary Card
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, finBlockTop, colW, finBlockHeight, 1, 1, 'S');
  doc.setFillColor(238, 243, 248);
  doc.rect(marginX, finBlockTop, colW, 5.5, 'F');
  doc.line(marginX, finBlockTop + 5.5, marginX + colW, finBlockTop + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);
  doc.text('RESUMO FINANCEIRO', marginX + 2.5, finBlockTop + 3.9);

  let fy = finBlockTop + 9.5;
  const drawFinRow = (label: string, val: string, opts?: { bold?: boolean; bg?: [number, number, number]; color?: [number, number, number] }) => {
    if (opts?.bg) {
      doc.setFillColor(...opts.bg);
      doc.rect(marginX + 0.5, fy - 3.4, colW - 1, 5, 'F');
    }
    doc.setFont('helvetica', opts?.bold ? 'bold' : 'normal');
    doc.setFontSize(opts?.bold ? 8 : 7.6);
    doc.setTextColor(...(opts?.color || [30, 41, 59]));
    doc.text(label, marginX + 2.5, fy);
    doc.setFont('courier', opts?.bold ? 'bold' : 'normal');
    doc.text(val, marginX + colW - 2.5, fy, { align: 'right' });
    fy += 5.1;
  };

  if (activeParts.length > 0) drawFinRow('Total Produtos / Peças', formatBRL(partsTotal));
  if (activeServices.length > 0) drawFinRow('Total Serviços', formatBRL(servicesTotal));
  if (visitFee > 0) drawFinRow('Taxa de Visita Técnica', formatBRL(visitFee));
  if (discount > 0) drawFinRow('Desconto Concedido', `-${formatBRL(discount)}`, { color: [185, 28, 28] });

  drawFinRow('VALOR TOTAL DA OS', formatBRL(grandTotal), {
    bold: true,
    bg: [232, 245, 233],
    color: [15, 23, 42]
  });
  drawFinRow('TOTAL PAGO', formatBRL(totalPaid), {
    bold: true,
    color: [22, 101, 52]
  });
  drawFinRow('SALDO RESTANTE A PAGAR', formatBRL(remainingBalance), {
    bold: true,
    bg: remainingBalance > 0.01 ? [255, 235, 238] : [232, 245, 233],
    color: remainingBalance > 0.01 ? [153, 27, 27] : [22, 101, 52]
  });

  if (os.payments && os.payments.length > 0 && fy < finBlockTop + finBlockHeight - 6) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(71, 85, 105);
    doc.text('LANÇAMENTOS / CONDIÇÕES:', marginX + 2.5, fy + 1);
    fy += 4.2;
    os.payments.slice(0, 3).forEach((p, idx) => {
      if (fy > finBlockTop + finBlockHeight - 1.5) return;
      const tipo =
        p.entryType === 'entrada'
          ? 'Entrada'
          : p.entryType === 'parcela'
          ? `Parc. ${p.installmentNumber || idx + 1}${p.totalInstallments ? '/' + p.totalInstallments : ''}`
          : 'À Vista';
      const meth = PAYMENT_METHOD_LABELS[p.method] || p.method;
      const st = p.status === 'pago' ? 'Pago' : `Venc. ${formatDateBR(p.dueDate)}`;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(51, 65, 85);
      doc.text(`${tipo} · ${meth} (${st})`, marginX + 2.5, fy);
      doc.setFont('courier', 'bold');
      doc.text(formatBRL(Number(p.amount || 0)), marginX + colW - 2.5, fy, { align: 'right' });
      fy += 3.8;
    });
  }

  // Right: PAGUE VIA PIX Card
  const pixX = marginX + colW + colGap;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.roundedRect(pixX, finBlockTop, colW, finBlockHeight, 1, 1, 'S');
  doc.setFillColor(15, 23, 42);
  doc.rect(pixX, finBlockTop, colW, 5.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text('PAGUE VIA PIX', pixX + 2.5, finBlockTop + 4);
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(110, 231, 183);
  doc.text(pixInfo.pixKeyShortLabel.toUpperCase(), pixX + colW - 2.5, finBlockTop + 4, { align: 'right' });

  const pixCenterX = pixX + colW / 2;
  if (isFullyPaid) {
    doc.setFillColor(236, 253, 245);
    doc.roundedRect(pixX + 6, finBlockTop + 16, colW - 12, 24, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(6, 95, 70);
    doc.text('OS 100% QUITADA', pixCenterX, finBlockTop + 24, { align: 'center' });
    doc.setFont('courier', 'bold');
    doc.setFontSize(12);
    doc.text(`Saldo: ${formatBRL(0)}`, pixCenterX, finBlockTop + 31, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(`Chave PIX (${pixInfo.pixKeyTypeLabel}): ${pixInfo.pixKeyDisplay}`, pixCenterX, finBlockTop + 36.5, { align: 'center' });
  } else if (!pixInfo.hasValidPixKey) {
    doc.setFillColor(255, 251, 235);
    doc.roundedRect(pixX + 5, finBlockTop + 17, colW - 10, 22, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(146, 64, 14);
    doc.text('CHAVE PIX NÃO CONFIGURADA', pixCenterX, finBlockTop + 24.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    const msg = doc.splitTextToSize(
      'Cadastre o CNPJ ou uma Chave PIX em Configurações para gerar o QR Code automaticamente.',
      colW - 14
    );
    doc.text(msg, pixCenterX, finBlockTop + 30, { align: 'center' });
  } else {
    if (pixQrPng) {
      const qrSize = 27;
      const qrX = pixCenterX - qrSize / 2;
      const qrY = finBlockTop + 8;
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.4);
      doc.roundedRect(qrX - 1, qrY - 1, qrSize + 2, qrSize + 2, 1, 1, 'S');
      try {
        doc.addImage(pixQrPng, 'PNG', qrX, qrY, qrSize, qrSize);
      } catch {}
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(51, 65, 85);
    doc.text('Escaneie o QR Code no app do seu banco', pixCenterX, finBlockTop + 40.5, { align: 'center' });

    if (hasDefinedValue) {
      doc.setFillColor(236, 253, 245);
      doc.roundedRect(pixX + 10, finBlockTop + 42.2, colW - 20, 5.8, 1, 1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(6, 95, 70);
      doc.text(`Saldo a Pagar: ${formatBRL(remainingBalance)}`, pixCenterX, finBlockTop + 46.2, { align: 'center' });
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(146, 64, 14);
      doc.text('QR Code Estático · Digite o valor no app do banco', pixCenterX, finBlockTop + 45.8, { align: 'center' });
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Chave PIX (${pixInfo.pixKeyTypeLabel}): ${pixInfo.pixKeyDisplay}`.slice(0, 46),
      pixCenterX,
      finBlockTop + 52.5,
      { align: 'center' }
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Favorecido: ${pixInfo.beneficiaryDisplayName}`.slice(0, 48), pixCenterX, finBlockTop + 56.8, { align: 'center' });
  }

  // ===== ASSINATURAS =====
  const sigY = finBlockTop + finBlockHeight + 17;
  const leftSigX = marginX + colW / 2;
  const rightSigX = pixX + colW / 2;

  if (os.signature?.signatureDataUrl && os.signature.signatureDataUrl.startsWith('data:image/')) {
    try {
      doc.addImage(
        os.signature.signatureDataUrl,
        detectJsPdfImageFormat(os.signature.signatureDataUrl),
        leftSigX - 20,
        sigY - 11,
        40,
        10
      );
    } catch {}
  }

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.line(leftSigX - 32, sigY, leftSigX + 32, sigY);
  doc.line(rightSigX - 32, sigY, rightSigX + 32, sigY);

  const { displayName } = buildCompanyLines(company);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text((os.clientName || 'CLIENTE').toUpperCase().slice(0, 38), leftSigX, sigY + 4, { align: 'center' });
  doc.text(displayName.toUpperCase().slice(0, 38), rightSigX, sigY + 4, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('Assinatura do Cliente', leftSigX, sigY + 7.8, { align: 'center' });
  doc.text('Assinatura do Responsável Técnico', rightSigX, sigY + 7.8, { align: 'center' });

  // ===== PÁGINA 2: TERMO DE GARANTIA (SE SOLICITADO) =====
  if (shouldRenderWarrantyPage) {
    doc.addPage();
    let wy = drawStandardHeader({
      doc,
      company,
      logoDataUrl,
      badgeLabel: 'TERMO DE GARANTIA',
      docNumberLine: `OS Nº ${os.code}`,
      subLabel: `Vinculado à OS Nº ${os.code}`,
      marginX,
      startY: 10
    });

    drawInfoCard(marginX, wy, colW, 28, 'DADOS DO CLIENTE', [
      ['NOME:', (os.clientName || '-').toUpperCase()],
      ['CPF/CNPJ:', `${os.clientDocument || '-'}   TEL: ${os.clientPhone || '-'}`],
      ['END.:', streetPart],
      ['CIDADE:', cityStatePart]
    ]);

    drawInfoCard(marginX + colW + colGap, wy, colW, 28, 'DETALHES DA GARANTIA', [
      ['MODALIDADE:', warrantyInfo.policyName],
      ['PRAZO:', `${warrantyInfo.days > 0 ? `${warrantyInfo.days} Dias` : 'Conforme Termo'}   VALIDADE: ${warrantyInfo.expiresAt ? formatDateBR(warrantyInfo.expiresAt) : 'A partir da entrega'}`],
      ['EQUIPAMENTO:', equipSummary],
      ['STATUS OS:', 'Entregue / Finalizada']
    ]);

    wy += 33;

    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, wy, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('CLÁUSULAS E CONDIÇÕES DO TERMO DE GARANTIA', marginX + 3, wy + 4.4);
    doc.setTextColor(252, 211, 77);
    doc.text(`OS Nº ${os.code}`, marginX + contentWidth - 3, wy + 4.4, { align: 'right' });

    wy += 11;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    const termsLines = doc.splitTextToSize(warrantyInfo.termsText, contentWidth - 6);
    termsLines.forEach((line: string) => {
      if (wy > pageHeight - 36) {
        doc.addPage();
        wy = 16;
      }
      doc.text(line, marginX + 3, wy);
      wy += 4.3;
    });

    const wSigY = Math.min(pageHeight - 18, Math.max(wy + 18, 220));
    doc.setDrawColor(15, 23, 42);
    doc.line(leftSigX - 32, wSigY, leftSigX + 32, wSigY);
    doc.line(rightSigX - 32, wSigY, rightSigX + 32, wSigY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(15, 23, 42);
    doc.text((os.clientName || 'CLIENTE').toUpperCase().slice(0, 38), leftSigX, wSigY + 4, { align: 'center' });
    doc.text(displayName.toUpperCase().slice(0, 38), rightSigX, wSigY + 4, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text('Ciência e Assinatura do Cliente', leftSigX, wSigY + 7.8, { align: 'center' });
    doc.text('Responsável pela Garantia', rightSigX, wSigY + 7.8, { align: 'center' });
  }

  const fileName = getServiceOrderDocumentName(os, shouldRenderWarrantyPage);
  doc.save(`${fileName}.pdf`);
}

/**
 * Gera e baixa o PDF A4 oficial de uma Venda Direta com o número da venda no nome do arquivo.
 */
export async function downloadSalePdf(params: {
  sale: DirectSale;
  company: CompanySettings;
  customFileBaseName?: string;
}): Promise<void> {
  const { sale, company, customFileBaseName } = params;
  const isPending = sale.paymentStatus !== 'pago' && sale.status !== 'cancelada';
  const pixInfo = buildCompanyCnpjPixBrCode({
    company,
    amount: isPending && sale.total > 0 ? sale.total : null,
    txidSource: sale.code
  });

  const [logoDataUrl, pixQrPng] = await Promise.all([
    resolveImageDataUrl(company.logoUrl),
    isPending && pixInfo.hasValidPixKey ? generatePixQrDataUrl(pixInfo.payload, 220) : Promise.resolve('')
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;

  let cursorY = drawStandardHeader({
    doc,
    company,
    logoDataUrl,
    badgeLabel: sale.status === 'cancelada' ? 'VENDA CANCELADA' : 'COMPROVANTE DE VENDA',
    docNumberLine: `VENDA Nº ${sale.code}`,
    subLabel: `Data: ${formatDateBR(sale.date)}`,
    marginX,
    startY: 10
  });

  // Client & Sale metadata
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, cursorY, contentWidth, 16, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text(`CLIENTE: ${(sale.clientName || 'Consumidor Final').toUpperCase()}`, marginX + 3, cursorY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const statusLabel =
    sale.status === 'cancelada'
      ? 'CANCELADA'
      : sale.paymentStatus === 'pago'
      ? 'PAGO / QUITADO'
      : 'PENDENTE';
  doc.text(
    `Tabela: ${(sale.priceType || 'varejo').toUpperCase()}   |   Status: ${statusLabel}   |   Terminal: ${sale.pdvTerminal || 'Balcão'}`,
    marginX + 3,
    cursorY + 12
  );

  cursorY += 20;

  // Items Table
  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    head: [['ITEM / PRODUTO', 'QTD', 'UNITÁRIO', 'TOTAL']],
    body: (sale.items || []).map(it => [
      it.name,
      `${it.quantity} ${it.unit || 'UN'}`,
      formatBRL(Number(it.price || 0)),
      formatBRL(Number(it.price || 0) * Number(it.quantity || 1))
    ]),
    styles: { fontSize: 8.2, cellPadding: 2.3, textColor: [15, 23, 42] },
    headStyles: { fillColor: [83, 56, 62], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'center', cellWidth: 24 },
      2: { halign: 'right', cellWidth: 28 },
      3: { halign: 'right', cellWidth: 30, fontStyle: 'bold' }
    },
    theme: 'grid'
  });

  cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 6;
  if (cursorY > pageHeight - 65) {
    doc.addPage();
    cursorY = 14;
  }

  // Payments & Total
  const paymentsList =
    sale.payments && sale.payments.length > 0
      ? sale.payments
      : [{ id: '1', method: sale.paymentMethod, amount: sale.total, netAmount: sale.total }];

  const leftW = isPending && pixInfo.hasValidPixKey ? contentWidth - 62 : contentWidth;
  doc.setFillColor(246, 239, 241);
  doc.setDrawColor(216, 216, 216);
  doc.roundedRect(marginX, cursorY, leftW, 38, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(83, 56, 62);
  doc.text('FORMAS DE PAGAMENTO', marginX + 3.5, cursorY + 6);

  let py = cursorY + 11;
  paymentsList.slice(0, 4).forEach(p => {
    const label = PAYMENT_METHOD_LABELS[p.method] || p.method;
    const brand = p.cardBrand ? ` (${p.cardBrand.toUpperCase()})` : '';
    const inst = p.method === 'cartao_credito' && p.installments && p.installments > 1 ? ` ${p.installments}x` : '';
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    doc.text(`${label}${brand}${inst}`, marginX + 3.5, py);
    doc.setFont('courier', 'bold');
    doc.text(formatBRL(Number(p.amount || 0)), marginX + leftW - 3.5, py, { align: 'right' });
    py += 4.5;
  });

  if (sale.calculatedDiscount > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(190, 18, 60);
    doc.text('Desconto Aplicado:', marginX + 3.5, cursorY + 29);
    doc.setFont('courier', 'bold');
    doc.text(`-${formatBRL(sale.calculatedDiscount)}`, marginX + leftW - 3.5, cursorY + 29, { align: 'right' });
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(83, 56, 62);
  doc.text('TOTAL DA VENDA:', marginX + 3.5, cursorY + 35);
  doc.setFont('courier', 'bold');
  doc.text(formatBRL(sale.total), marginX + leftW - 3.5, cursorY + 35, { align: 'right' });

  // PIX QR Box if pending
  if (isPending && pixInfo.hasValidPixKey && pixQrPng) {
    const boxX = marginX + leftW + 4;
    const boxW = 58;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.roundedRect(boxX, cursorY, boxW, 38, 1.5, 1.5, 'S');
    doc.setFillColor(15, 23, 42);
    doc.rect(boxX, cursorY, boxW, 5.2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.text(`PAGUE VIA PIX (${pixInfo.pixKeyTypeLabel.toUpperCase()})`, boxX + boxW / 2, cursorY + 3.6, { align: 'center' });

    try {
      doc.addImage(pixQrPng, 'PNG', boxX + (boxW - 22) / 2, cursorY + 6.5, 22, 22);
    } catch {}
    doc.setFont('courier', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pixInfo.pixKeyDisplay.slice(0, 30), boxX + boxW / 2, cursorY + 32.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(pixInfo.beneficiaryDisplayName.slice(0, 32), boxX + boxW / 2, cursorY + 36, { align: 'center' });
  }

  const baseName = customFileBaseName || getSaleDocumentName(sale);
  doc.save(`${baseName}.pdf`);
}

/**
 * Gera e baixa o PDF 80mm de um Comprovante de Caixa / PDV com o número do documento.
 */
export function downloadPdvMovementPdf(params: {
  mov: CashRegisterMovement;
  company: CompanySettings;
}): void {
  const { mov, company } = params;
  const paymentsList =
    mov.payments && mov.payments.length > 0
      ? mov.payments
      : [{ method: mov.paymentMethod, amount: mov.grossAmount }];

  const estimatedHeight = Math.max(120, 92 + paymentsList.length * 5);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, estimatedHeight] });
  const w = 80;
  const mx = 4;
  let y = 7;

  doc.setTextColor(20, 20, 20);
  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.text((company.tradeName || company.companyName || 'FIRE GESTÃO').slice(0, 32), w / 2, y, { align: 'center' });
  y += 4;

  doc.setFont('courier', 'normal');
  doc.setFontSize(7.2);
  if (company.cnpj) {
    doc.text(`CNPJ: ${company.cnpj}`, w / 2, y, { align: 'center' });
    y += 3.5;
  }
  if (company.phone) {
    doc.text(`Tel: ${company.phone}`, w / 2, y, { align: 'center' });
    y += 3.5;
  }

  doc.line(mx, y, w - mx, y);
  y += 4.2;

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.text('COMPROVANTE DE CAIXA / PDV', w / 2, y, { align: 'center' });
  y += 4;
  doc.line(mx, y, w - mx, y);
  y += 4.2;

  const row = (l: string, r: string, bold = false) => {
    doc.setFont('courier', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 8 : 7.2);
    doc.text(l, mx, y);
    doc.text(r, w - mx, y, { align: 'right' });
    y += bold ? 4.2 : 3.6;
  };

  row('Documento:', String(mov.sourceCode || mov.id).slice(0, 22), true);
  row('Terminal:', String(mov.terminalName || 'Caixa 01').slice(0, 22));
  row('Operador:', String(mov.operatorName || '-').slice(0, 22));
  row('Data/Hora:', formatDateTimeBR(mov.createdAt));
  if (mov.clientName) row('Cliente:', mov.clientName.slice(0, 22));

  doc.line(mx, y, w - mx, y);
  y += 3.8;

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);
  doc.text('DESCRICAO:', mx, y);
  y += 3.5;
  doc.setFont('courier', 'normal');
  const descLines = doc.splitTextToSize(mov.description || '-', w - mx * 2);
  doc.text(descLines, mx, y);
  y += descLines.length * 3.4 + 2;

  doc.line(mx, y, w - mx, y);
  y += 4;

  paymentsList.forEach((p: any) => {
    const label = PAYMENT_METHOD_LABELS[p.method as PaymentMethod] || String(p.method);
    const brandTxt = p.cardBrand
      ? ` ${String(p.cardBrand).toUpperCase()}${p.installments && p.installments > 1 ? ` ${p.installments}x` : ''}`
      : '';
    row(`${label}${brandTxt}`.slice(0, 24), formatBRL(Number(p.amount || 0)));
  });

  doc.line(mx, y, w - mx, y);
  y += 4.2;

  row('TOTAL PAGO:', formatBRL(mov.grossAmount), true);
  if (mov.amountReceived) row('Recebido Especie:', formatBRL(mov.amountReceived));
  if (mov.changeAmount && mov.changeAmount > 0) row('TROCO:', formatBRL(mov.changeAmount), true);
  if (mov.nsu) row('NSU / Aut.:', String(mov.nsu).slice(0, 20));

  y += 3;
  doc.line(mx, y, w - mx, y);
  y += 4;
  doc.setFont('courier', 'normal');
  doc.setFontSize(6.8);
  doc.text('Documento nao fiscal - Obrigado!', w / 2, y, { align: 'center' });

  const fileBaseName = buildDocumentFileName('Comprovante-PDV', mov.sourceCode || mov.id);
  doc.save(`${fileBaseName}.pdf`);
}

/**
 * Gera e baixa o PDF oficial do Fechamento Fiscal & Contábil mensal.
 */
export async function downloadAccountingClosingPdf(params: {
  company: CompanySettings;
  selectedMonthYear: string;
  grossServicesRevenue: number;
  totalGoodsRevenue: number;
  totalGrossBilling: number;
  estimatedTaxServices: number;
  estimatedTaxGoods: number;
  totalEstimatedTaxes: number;
  effectiveTaxRatePercent: number;
  totalCardFees: number;
  totalPurchasesCost: number;
  monthOrders: ServiceOrder[];
  monthSales: DirectSale[];
}): Promise<void> {
  const {
    company,
    selectedMonthYear,
    grossServicesRevenue,
    totalGoodsRevenue,
    totalGrossBilling,
    estimatedTaxServices,
    estimatedTaxGoods,
    totalEstimatedTaxes,
    effectiveTaxRatePercent,
    totalCardFees,
    totalPurchasesCost,
    monthOrders,
    monthSales
  } = params;

  const logoDataUrl = await resolveImageDataUrl(company.logoUrl);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const marginX = 12;

  let cursorY = drawStandardHeader({
    doc,
    company,
    logoDataUrl,
    badgeLabel: 'FECHAMENTO FISCAL',
    docNumberLine: `COMP. ${selectedMonthYear}`,
    subLabel: `Emissão: ${new Date().toLocaleDateString('pt-BR')}`,
    marginX,
    startY: 10
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    head: [['CONSOLIDAÇÃO TRIBUTÁRIA E FINANCEIRA DO MÊS', 'VALOR']],
    body: [
      ['Serviços Prestados (NFS-e / ISS)', formatBRL(grossServicesRevenue)],
      ['Venda de Peças e Mercadorias (NF-e / ICMS)', formatBRL(totalGoodsRevenue)],
      ['FATURAMENTO BRUTO TOTAL', formatBRL(totalGrossBilling)],
      ['Estimativa DAS Serviços (Anexo III ~6%)', formatBRL(estimatedTaxServices)],
      ['Estimativa DAS Comércio (Anexo I ~4%)', formatBRL(estimatedTaxGoods)],
      [`TOTAL ESTIMADO DE TRIBUTOS (Alíquota Efetiva ${effectiveTaxRatePercent.toFixed(2)}%)`, formatBRL(totalEstimatedTaxes)],
      ['Taxas de Operadoras de Cartão Deduzidas', formatBRL(totalCardFees)],
      ['Compras de Fornecedores / XML no Período', formatBRL(totalPurchasesCost)]
    ],
    styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right', cellWidth: 42, fontStyle: 'bold' } },
    theme: 'grid'
  });

  cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 6;

  if (monthOrders.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [[`ORDENS DE SERVIÇO FATURADAS (${monthOrders.length})`, 'CLIENTE', 'DATA', 'TOTAL']],
      body: monthOrders.map(os => {
        const fin = calculateServiceOrderFinancials(os, 0);
        return [
          `OS Nº ${os.code}`,
          os.clientName || '-',
          formatDateBR(os.completionDate || os.openDate),
          formatBRL(fin.grandTotal)
        ];
      }),
      styles: { fontSize: 7.8, cellPadding: 2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [238, 243, 248], textColor: [30, 41, 59], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 32, fontStyle: 'bold' },
        2: { halign: 'center', cellWidth: 24 },
        3: { halign: 'right', cellWidth: 28, fontStyle: 'bold' }
      },
      theme: 'grid'
    });
    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 6;
  }

  if (monthSales.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [[`VENDAS DIRETAS / BALCÃO (${monthSales.length})`, 'CLIENTE', 'DATA', 'TOTAL']],
      body: monthSales.map(s => [
        s.code,
        s.clientName || '-',
        formatDateBR(s.date),
        formatBRL(s.total)
      ]),
      styles: { fontSize: 7.8, cellPadding: 2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [238, 243, 248], textColor: [30, 41, 59], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 32, fontStyle: 'bold' },
        2: { halign: 'center', cellWidth: 24 },
        3: { halign: 'right', cellWidth: 28, fontStyle: 'bold' }
      },
      theme: 'grid'
    });
  }

  const fileName = buildDocumentFileName('Fechamento-Fiscal', selectedMonthYear);
  doc.save(`${fileName}.pdf`);
}

/**
 * Gera e baixa o PDF paisagem do Relatório de Lucratividade por Funcionário.
 */
export async function downloadProfitabilityReportPdf(params: {
  company: CompanySettings;
  selectedMonthYear: string;
  reports: EmployeeProfitabilityReport[];
  vehicles: Vehicle[];
}): Promise<void> {
  const { company, selectedMonthYear, reports, vehicles } = params;
  const logoDataUrl = await resolveImageDataUrl(company.logoUrl);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const marginX = 12;

  const cursorY = drawStandardHeader({
    doc,
    company,
    logoDataUrl,
    badgeLabel: 'LUCRATIVIDADE',
    docNumberLine: `COMP. ${selectedMonthYear}`,
    subLabel: `Emissão: ${new Date().toLocaleDateString('pt-BR')}`,
    marginX,
    startY: 10
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    head: [[
      'FUNCIONÁRIO',
      'CARGO / VEÍCULO',
      'OS',
      'RECEITA',
      'PEÇAS',
      'SALÁRIO + ENC.',
      'COMISSÃO',
      'FROTA / DESP.',
      'LUCRO LÍQUIDO',
      'MARGEM'
    ]],
    body: reports.map(r => {
      const veh = vehicles.find(v => v.id === r.employee.assignedVehicleId);
      const fleetAndExtras =
        r.fuelCost +
        r.vehicleDirectMaintenanceCost +
        r.vehicleProratedFixedCost +
        r.mealsCost +
        r.cellphoneCost;
      return [
        r.employee.name,
        `${r.employee.role || '-'}${veh ? ` · ${veh.plate}` : ''}`,
        String(r.ordersCount),
        formatBRL(r.totalRevenue),
        formatBRL(r.partsCost),
        formatBRL(r.baseSalary + r.benefitsCharges),
        formatBRL(r.commissionEarned),
        formatBRL(fleetAndExtras),
        formatBRL(r.netProfit),
        `${r.netMarginPercent.toFixed(1)}%`
      ];
    }),
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      2: { halign: 'center', cellWidth: 12 },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold' },
      9: { halign: 'right', fontStyle: 'bold', cellWidth: 18 }
    },
    theme: 'grid'
  });

  const fileName = buildDocumentFileName('Relatorio-Lucratividade', selectedMonthYear);
  doc.save(`${fileName}.pdf`);
}

export function buildClientMaterialListWhatsAppText(params: {
  company: CompanySettings;
  list: ServiceOrderClientMaterialList;
  osCode?: string;
  clientName?: string;
  hidePrices?: boolean;
}): string {
  const { company, list, osCode, clientName } = params;
  const hidePrices = params.hidePrices ?? list.hidePrices;
  const companyTitle = company.tradeName || company.companyName || 'FIRE GESTÃO';

  const lines: string[] = [];
  lines.push(`*LISTA DE MATERIAIS PARA COMPRA*`);
  lines.push(`*${companyTitle}*`);
  if (osCode) lines.push(`OS: *${osCode}*`);
  if (clientName) lines.push(`Cliente: ${clientName}`);
  lines.push(`Serviço: ${list.serviceName}`);
  lines.push(`Data: ${formatDateBR(list.createdAt)}`);
  lines.push('');
  lines.push('*Itens necessários:*');

  let estimatedTotal = 0;
  list.items.forEach((item, index) => {
    const qty = Number(item.quantity || 0);
    const unit = item.unit || 'UN';
    const lineTotal = qty * Number(item.unitPrice || 0);
    estimatedTotal += lineTotal;

    const pricePart = hidePrices
      ? ''
      : ` — Ref.: ${formatBRL(item.unitPrice)}/${unit} (Subtotal: ${formatBRL(lineTotal)})`;
    lines.push(`${index + 1}. *${qty} ${unit}* — ${item.name}${pricePart}`);
    if (item.notes && item.notes.trim()) {
      lines.push(`   ↳ Especificação: ${item.notes.trim()}`);
    }
  });

  if (!hidePrices && estimatedTotal > 0) {
    lines.push('');
    lines.push(`*Estimativa de referência:* ${formatBRL(estimatedTotal)}`);
  }

  lines.push('');
  lines.push('_Obs.: Lista gerada para aquisição externa pelo cliente. Em caso de dúvida sobre especificações técnicas, fale com nossa equipe._');
  if (company.phone) {
    lines.push(`Contato: ${company.phone}`);
  }

  return lines.join('\n');
}

export async function downloadClientMaterialListPdf(params: {
  company: CompanySettings;
  list: ServiceOrderClientMaterialList;
  osCode?: string;
  clientName?: string;
  clientDocument?: string;
  clientPhone?: string;
  clientAddress?: string;
  hidePrices?: boolean;
}): Promise<void> {
  const { company, list, osCode, clientName, clientDocument, clientPhone, clientAddress } = params;
  const hidePrices = params.hidePrices ?? list.hidePrices;
  const logoDataUrl = await resolveImageDataUrl(company.logoUrl);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  let cursorY = drawStandardHeader({
    doc,
    company,
    logoDataUrl,
    badgeLabel: 'LISTA DE MATERIAIS',
    docNumberLine: osCode ? `REF. ${osCode}` : 'COMPRA EXTERNA',
    subLabel: `Emissão: ${formatDateBR(list.createdAt)}`,
    marginX,
    startY: 12
  });

  // Client & Service info box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, cursorY, contentWidth, 24, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('DADOS DO ATENDIMENTO / SERVIÇO VINCULADO', marginX + 3, cursorY + 5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Cliente: ${clientName || 'Não informado'}`, marginX + 3, cursorY + 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const subDetails = [
    clientDocument ? `CPF/CNPJ: ${clientDocument}` : '',
    clientPhone ? `Tel: ${clientPhone}` : '',
    osCode ? `Ordem de Serviço: ${osCode}` : ''
  ]
    .filter(Boolean)
    .join('   |   ');
  if (subDetails) {
    doc.text(subDetails, marginX + 3, cursorY + 15.2);
  }
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(83, 56, 62);
  doc.text(`Serviço: ${list.serviceName}`, marginX + 3, cursorY + 20.5);

  if (clientAddress) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    const addrShort = clientAddress.length > 75 ? `${clientAddress.slice(0, 72)}...` : clientAddress;
    doc.text(addrShort, pageWidth - marginX - 3, cursorY + 20.5, { align: 'right' });
  }

  cursorY += 29;

  // Subtitle notice
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Relação técnica de materiais e insumos recomendados para execução do serviço acima (compra externa pelo cliente).',
    marginX,
    cursorY
  );
  cursorY += 4;

  const estimatedTotal = list.items.reduce(
    (sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0),
    0
  );

  const head = hidePrices
    ? [['#', 'MATERIAL / DESCRIÇÃO TÉCNICA', 'UNID.', 'QTD.', 'CHECK']]
    : [['#', 'MATERIAL / DESCRIÇÃO TÉCNICA', 'UNID.', 'QTD.', 'REF. UNIT.', 'SUBTOTAL']];

  const body = list.items.map((item, idx) => {
    const descLines = [item.name];
    if (item.notes && item.notes.trim()) {
      descLines.push(`Especificação: ${item.notes.trim()}`);
    }
    const qty = Number(item.quantity || 0);
    const unit = item.unit || 'UN';
    if (hidePrices) {
      return [String(idx + 1), descLines.join('\n'), unit, String(qty), '[   ]'];
    }
    const lineTotal = qty * Number(item.unitPrice || 0);
    return [
      String(idx + 1),
      descLines.join('\n'),
      unit,
      String(qty),
      formatBRL(item.unitPrice),
      formatBRL(lineTotal)
    ];
  });

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX },
    head,
    body,
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 3,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2
    },
    headStyles: {
      fillColor: [83, 56, 62],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8
    },
    columnStyles: hidePrices
      ? {
          0: { halign: 'center', cellWidth: 10 },
          1: { cellWidth: 'auto' },
          2: { halign: 'center', cellWidth: 18 },
          3: { halign: 'center', cellWidth: 18, fontStyle: 'bold' },
          4: { halign: 'center', cellWidth: 18 }
        }
      : {
          0: { halign: 'center', cellWidth: 10 },
          1: { cellWidth: 'auto' },
          2: { halign: 'center', cellWidth: 16 },
          3: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
          4: { halign: 'right', cellWidth: 26 },
          5: { halign: 'right', cellWidth: 28, fontStyle: 'bold' }
        }
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 20;
  let noteY = finalY + 6;

  if (!hidePrices && estimatedTotal > 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(pageWidth - marginX - 72, noteY, 72, 10, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Estimativa de Referência:', pageWidth - marginX - 69, noteY + 6.3);
    doc.setTextColor(83, 56, 62);
    doc.text(formatBRL(estimatedTotal), pageWidth - marginX - 3, noteY + 6.3, { align: 'right' });
    noteY += 15;
  }

  if (noteY < pageHeight - 28) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Nota: Esta lista refere-se exclusivamente a materiais a serem adquiridos pelo cliente fora da empresa e não compõe cobrança nem baixa de estoque na Ordem de Serviço.',
      marginX,
      noteY,
      { maxWidth: contentWidth }
    );
  }

  // Footer
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${company.tradeName || company.companyName || 'FIRE GESTÃO'} · Lista de Materiais para o Cliente`,
      marginX,
      pageHeight - 8
    );
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - marginX, pageHeight - 8, { align: 'right' });
  }

  const refCode = osCode ? osCode.replace(/^OS[-_\s]*/i, '') : 'Avulsa';
  const fileName = buildDocumentFileName('Lista-Materiais-OS', refCode);
  doc.save(`${fileName}.pdf`);
}

