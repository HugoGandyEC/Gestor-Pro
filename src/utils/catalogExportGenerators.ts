import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Client, CompanySettings, Product, ServiceCatalogItem } from '../types';

export type CatalogExportFormat = 'pdf' | 'xlsx' | 'csv';
export type CatalogExportEntity = 'clients' | 'products' | 'services';

const formatBRL = (value: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number.isFinite(value) ? value : 0
  );

const formatNumberBR = (value: number, decimals = 2): string =>
  Number.isFinite(value) ? value.toFixed(decimals).replace('.', ',') : '0,00';

const todayStamp = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const safeCsvCell = (value: string | number | undefined | null): string => {
  const str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (str.includes(';') || str.includes('"') || str.includes(',')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

const triggerBlobDownload = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const loadImageDataUrl = async (
  src?: string
): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> => {
  if (!src) return null;
  if (src.startsWith('data:image/')) {
    const format: 'PNG' | 'JPEG' =
      src.includes('image/jpeg') || src.includes('image/jpg') ? 'JPEG' : 'PNG';
    return { dataUrl: src, format };
  }
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    if (!dataUrl.startsWith('data:image/')) return null;
    const format: 'PNG' | 'JPEG' =
      dataUrl.includes('image/jpeg') || dataUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
    return { dataUrl, format };
  } catch {
    return null;
  }
};

const drawPdfHeaderAndFooter = async (
  doc: jsPDF,
  company: CompanySettings | undefined,
  title: string,
  subtitle: string,
  summaryText: string
): Promise<number> => {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;

  const companyDisplay =
    company?.tradeName || company?.companyName || 'Sistema de Gestão';
  const contactLine = [
    company?.cnpj ? `CNPJ: ${company.cnpj}` : '',
    company?.phone ? `Tel: ${company.phone}` : '',
    company?.city ? `${company.city}${company.state ? `/${company.state}` : ''}` : ''
  ]
    .filter(Boolean)
    .join('  |  ');

  const logo = await loadImageDataUrl(company?.logoUrl);
  let textStartX = margin;

  if (logo) {
    try {
      doc.addImage(logo.dataUrl, logo.format, margin, 9, 18, 14, undefined, 'FAST');
      textStartX = margin + 21;
    } catch {
      textStartX = margin;
    }
  }

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(companyDisplay.toUpperCase(), textStartX, 14);

  if (contactLine) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(contactLine, textStartX, 18.8);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Emitido em ${new Date().toLocaleString('pt-BR')}`,
    pageWidth - margin,
    13.5,
    { align: 'right' }
  );

  // Title badge on right
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(83, 56, 62);
  doc.text(title.toUpperCase(), pageWidth - margin, 19.2, { align: 'right' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(margin, 25, pageWidth - margin, 25);

  // Summary strip
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, 27.5, pageWidth - margin * 2, 10.5, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(subtitle, margin + 3, 32.3);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(summaryText, margin + 3, 36.4);

  return 41;
};

const addPageNumbers = (doc: jsPDF) => {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${i} de ${totalPages}`, pageWidth - 12, pageHeight - 6, {
      align: 'right'
    });
  }
};

const exportSheetToXlsx = (
  rows: Record<string, string | number>[],
  sheetName: string,
  fileName: string
) => {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  if (rows.length > 0) {
    const keys = Object.keys(rows[0]);
    worksheet['!cols'] = keys.map(key => {
      const maxLen = Math.max(
        key.length,
        ...rows.map(r => String(r[key] ?? '').length)
      );
      return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
    });
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, fileName);
};

const exportRowsToCsv = (
  headers: string[],
  rows: (string | number | undefined | null)[][],
  fileName: string
) => {
  const lines = [
    headers.map(safeCsvCell).join(';'),
    ...rows.map(r => r.map(safeCsvCell).join(';'))
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], {
    type: 'text/csv;charset=utf-8;'
  });
  triggerBlobDownload(blob, fileName);
};

// =============================================================================
// 1. EXPORTAÇÃO DE CLIENTES
// =============================================================================
export const exportClientsData = async (
  clients: Client[],
  format: CatalogExportFormat,
  company?: CompanySettings
): Promise<void> => {
  const stamp = todayStamp();

  const normalized = clients.map(c => {
    const safeDoc = c.document || '';
    const isPj = c.personType === 'PJ' || safeDoc.replace(/\D/g, '').length === 14;
    const primaryAddr = c.addresses?.find(a => a.isDefault) || c.addresses?.[0] || {
      title: 'Principal',
      cep: c.cep || '',
      street: c.street || '',
      number: c.number || '',
      complement: c.complement || '',
      neighborhood: c.neighborhood || '',
      city: c.city || '',
      state: c.state || ''
    };

    return {
      id: c.id,
      personType: isPj ? 'PJ' : 'PF',
      customerType: c.customerType === 'atacado' ? 'Atacado' : 'Varejo',
      name: c.name || '',
      tradeName: c.tradeName || '',
      document: safeDoc,
      rg: c.rg || '',
      stateRegistration: c.stateRegistration || '',
      contactPerson: c.contactPerson || '',
      email: c.email || '',
      phone: c.phone || '',
      secondaryPhone: c.secondaryPhone || '',
      cep: primaryAddr.cep || c.cep || '',
      street: primaryAddr.street || c.street || '',
      number: primaryAddr.number || c.number || '',
      complement: primaryAddr.complement || c.complement || '',
      neighborhood: primaryAddr.neighborhood || c.neighborhood || '',
      city: primaryAddr.city || c.city || '',
      state: primaryAddr.state || c.state || '',
      addressesCount: c.addresses ? c.addresses.length : 1,
      notes: c.notes || '',
      createdAt: c.createdAt || ''
    };
  });

  if (format === 'csv') {
    const headers = [
      'Tipo_Pessoa',
      'Tipo_Cliente',
      'Nome_Razao_Social',
      'Nome_Fantasia',
      'CPF_CNPJ',
      'RG',
      'Inscricao_Estadual',
      'Contato_Responsavel',
      'Email',
      'Telefone',
      'Telefone_Secundario',
      'CEP',
      'Logradouro',
      'Numero',
      'Complemento',
      'Bairro',
      'Cidade',
      'UF',
      'Qtd_Enderecos',
      'Observacoes',
      'Data_Cadastro'
    ];
    const rows = normalized.map(c => [
      c.personType,
      c.customerType,
      c.name,
      c.tradeName,
      c.document,
      c.rg,
      c.stateRegistration,
      c.contactPerson,
      c.email,
      c.phone,
      c.secondaryPhone,
      c.cep,
      c.street,
      c.number,
      c.complement,
      c.neighborhood,
      c.city,
      c.state,
      c.addressesCount,
      c.notes,
      c.createdAt
    ]);
    exportRowsToCsv(headers, rows, `Clientes-${stamp}.csv`);
    return;
  }

  if (format === 'xlsx') {
    const sheetRows = normalized.map(c => ({
      'Tipo Pessoa': c.personType,
      'Perfil': c.customerType,
      'Nome / Razão Social': c.name,
      'Nome Fantasia': c.tradeName,
      'CPF / CNPJ': c.document,
      'RG': c.rg,
      'Inscrição Estadual': c.stateRegistration,
      'Contato / Responsável': c.contactPerson,
      'E-mail': c.email,
      'Telefone': c.phone,
      'Telefone Secundário': c.secondaryPhone,
      'CEP': c.cep,
      'Logradouro': c.street,
      'Número': c.number,
      'Complemento': c.complement,
      'Bairro': c.neighborhood,
      'Cidade': c.city,
      'UF': c.state,
      'Qtd. Endereços': c.addressesCount,
      'Observações': c.notes,
      'Data Cadastro': c.createdAt
    }));
    exportSheetToXlsx(sheetRows, 'Clientes', `Clientes-${stamp}.xlsx`);
    return;
  }

  // PDF
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const totalPj = normalized.filter(c => c.personType === 'PJ').length;
  const totalPf = normalized.length - totalPj;
  const totalAtacado = normalized.filter(c => c.customerType === 'Atacado').length;

  const startY = await drawPdfHeaderAndFooter(
    doc,
    company,
    'Relatório de Clientes',
    `Base de Clientes Cadastrados (${normalized.length} registro${normalized.length === 1 ? '' : 's'})`,
    `Pessoa Jurídica: ${totalPj}  ·  Pessoa Física: ${totalPf}  ·  Atacado: ${totalAtacado}  ·  Varejo: ${normalized.length - totalAtacado}`
  );

  autoTable(doc, {
    startY,
    margin: { left: 12, right: 12, bottom: 14 },
    head: [['Tipo', 'Perfil', 'Nome / Razão Social', 'CPF / CNPJ', 'Telefone', 'E-mail', 'Cidade / UF']],
    body: normalized.map(c => [
      c.personType,
      c.customerType,
      c.tradeName && c.tradeName !== c.name ? `${c.name}\n(${c.tradeName})` : c.name,
      c.document || '-',
      c.phone || '-',
      c.email || '-',
      [c.city, c.state].filter(Boolean).join('/') || '-'
    ]),
    styles: {
      fontSize: 7.8,
      cellPadding: 2.2,
      textColor: [30, 41, 59],
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: [83, 56, 62],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 18, halign: 'center' },
      2: { cellWidth: 72 },
      3: { cellWidth: 36 },
      4: { cellWidth: 34 },
      5: { cellWidth: 56 },
      6: { cellWidth: 'auto' }
    }
  });

  addPageNumbers(doc);
  doc.save(`Clientes-${stamp}.pdf`);
};

// =============================================================================
// 2. EXPORTAÇÃO DE PRODUTOS
// =============================================================================
export const exportProductsData = async (
  products: Product[],
  format: CatalogExportFormat,
  company?: CompanySettings
): Promise<void> => {
  const stamp = todayStamp();

  if (format === 'csv') {
    const headers = [
      'Codigo',
      'SKU',
      'Codigo_Barras',
      'Nome',
      'Marca',
      'Modelo',
      'Categoria',
      'Subcategoria',
      'Unidade',
      'Estoque_Atual',
      'Estoque_Minimo',
      'Preco_Custo',
      'Margem_Lucro_Pct',
      'Preco_Varejo',
      'Preco_Atacado',
      'NCM',
      'ICMS_Pct',
      'Descricao'
    ];
    const rows = products.map(p => [
      p.code,
      p.sku || '',
      p.barcode || '',
      p.name,
      p.brand || '',
      p.model || '',
      p.category || '',
      p.subcategory || '',
      p.unit || 'UN',
      p.currentStock,
      p.minStock,
      formatNumberBR(p.costPrice),
      formatNumberBR(p.profitMarginPercent ?? 0, 1),
      formatNumberBR(p.retailPrice),
      formatNumberBR(p.wholesalePrice),
      p.ncm || '',
      formatNumberBR(p.icmsRate ?? 0, 1),
      p.description || ''
    ]);
    exportRowsToCsv(headers, rows, `Produtos-${stamp}.csv`);
    return;
  }

  if (format === 'xlsx') {
    const sheetRows = products.map(p => ({
      'Código': p.code,
      'SKU': p.sku || '',
      'Código de Barras': p.barcode || '',
      'Produto': p.name,
      'Marca': p.brand || '',
      'Modelo': p.model || '',
      'Categoria': p.category || '',
      'Subcategoria': p.subcategory || '',
      'Unidade': p.unit || 'UN',
      'Estoque Atual': Number(p.currentStock || 0),
      'Estoque Mínimo': Number(p.minStock || 0),
      'Preço Custo (R$)': Number(p.costPrice || 0),
      'Margem (%)': Number(p.profitMarginPercent ?? 0),
      'Preço Varejo (R$)': Number(p.retailPrice || 0),
      'Preço Atacado (R$)': Number(p.wholesalePrice || 0),
      'Valor Estoque Custo (R$)': Number(((p.currentStock || 0) * (p.costPrice || 0)).toFixed(2)),
      'NCM': p.ncm || '',
      'ICMS (%)': Number(p.icmsRate ?? 0),
      'Descrição': p.description || ''
    }));
    exportSheetToXlsx(sheetRows, 'Produtos', `Produtos-${stamp}.xlsx`);
    return;
  }

  // PDF
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const totalCostStock = products.reduce(
    (sum, p) => sum + Math.max(0, Number(p.currentStock || 0)) * Number(p.costPrice || 0),
    0
  );
  const totalRetailStock = products.reduce(
    (sum, p) => sum + Math.max(0, Number(p.currentStock || 0)) * Number(p.retailPrice || 0),
    0
  );
  const lowStockCount = products.filter(p => Number(p.currentStock || 0) <= Number(p.minStock || 0)).length;

  const startY = await drawPdfHeaderAndFooter(
    doc,
    company,
    'Catálogo de Produtos & Estoque',
    `Produtos Cadastrados (${products.length} item${products.length === 1 ? '' : 'ns'})`,
    `Valor em Estoque (Custo): ${formatBRL(totalCostStock)}  ·  Valor Potencial (Varejo): ${formatBRL(totalRetailStock)}  ·  Estoque Baixo: ${lowStockCount}`
  );

  autoTable(doc, {
    startY,
    margin: { left: 12, right: 12, bottom: 14 },
    head: [['Código', 'Produto', 'Categoria', 'Marca', 'Un.', 'Estoque', 'Custo', 'Varejo', 'Atacado', 'NCM']],
    body: products.map(p => [
      p.code || '-',
      p.name || '-',
      p.category || '-',
      p.brand || '-',
      p.unit || 'UN',
      `${Number(p.currentStock || 0)} (mín. ${Number(p.minStock || 0)})`,
      formatBRL(Number(p.costPrice || 0)),
      formatBRL(Number(p.retailPrice || 0)),
      formatBRL(Number(p.wholesalePrice || 0)),
      p.ncm || '-'
    ]),
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      textColor: [30, 41, 59],
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: [83, 56, 62],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.8
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    columnStyles: {
      0: { cellWidth: 22 },
      1: { cellWidth: 68 },
      2: { cellWidth: 32 },
      3: { cellWidth: 24 },
      4: { cellWidth: 12, halign: 'center' },
      5: { cellWidth: 26, halign: 'center' },
      6: { cellWidth: 22, halign: 'right' },
      7: { cellWidth: 22, halign: 'right' },
      8: { cellWidth: 22, halign: 'right' },
      9: { cellWidth: 'auto', halign: 'center' }
    }
  });

  addPageNumbers(doc);
  doc.save(`Produtos-${stamp}.pdf`);
};

// =============================================================================
// 3. EXPORTAÇÃO DE SERVIÇOS TABELADOS
// =============================================================================
export const exportServicesData = async (
  services: ServiceCatalogItem[],
  format: CatalogExportFormat,
  company?: CompanySettings
): Promise<void> => {
  const stamp = todayStamp();

  if (format === 'csv') {
    const headers = [
      'Codigo',
      'Nome_Servico',
      'Categoria',
      'Horas_Padrao',
      'Preco_Padrao',
      'Preco_Minimo'
    ];
    const rows = services.map(s => [
      s.code,
      s.name,
      s.category,
      formatNumberBR(Number(s.defaultHours || 0), 2),
      formatNumberBR(Number(s.standardPrice || 0), 2),
      formatNumberBR(Number(s.minPrice || 0), 2)
    ]);
    exportRowsToCsv(headers, rows, `Servicos-${stamp}.csv`);
    return;
  }

  if (format === 'xlsx') {
    const sheetRows = services.map(s => ({
      'Código / SKU': s.code,
      'Nome do Serviço': s.name,
      'Categoria': s.category,
      'Horas Estimadas': Number(s.defaultHours || 0),
      'Preço Padrão (R$)': Number(s.standardPrice || 0),
      'Preço Mínimo (R$)': Number(s.minPrice || 0)
    }));
    exportSheetToXlsx(sheetRows, 'Servicos', `Servicos-${stamp}.xlsx`);
    return;
  }

  // PDF
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const avgPrice =
    services.length > 0
      ? services.reduce((sum, s) => sum + Number(s.standardPrice || 0), 0) / services.length
      : 0;
  const categoriesCount = new Set(services.map(s => s.category).filter(Boolean)).size;

  const startY = await drawPdfHeaderAndFooter(
    doc,
    company,
    'Tabela de Serviços',
    `Catálogo de Serviços Tabelados (${services.length} serviço${services.length === 1 ? '' : 's'})`,
    `Categorias: ${categoriesCount}  ·  Preço Médio Padrão: ${formatBRL(avgPrice)}`
  );

  autoTable(doc, {
    startY,
    margin: { left: 12, right: 12, bottom: 14 },
    head: [['Código', 'Serviço', 'Categoria', 'Tempo Padrão', 'Preço Padrão', 'Preço Mínimo']],
    body: services.map(s => [
      s.code || '-',
      s.name || '-',
      s.category || '-',
      `${Number(s.defaultHours || 0)} h`,
      formatBRL(Number(s.standardPrice || 0)),
      formatBRL(Number(s.minPrice || 0))
    ]),
    styles: {
      fontSize: 8.2,
      cellPadding: 2.5,
      textColor: [30, 41, 59],
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: [83, 56, 62],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.4
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 62 },
      2: { cellWidth: 34 },
      3: { cellWidth: 22, halign: 'center' },
      4: { cellWidth: 22, halign: 'right' },
      5: { cellWidth: 'auto', halign: 'right' }
    }
  });

  addPageNumbers(doc);
  doc.save(`Servicos-${stamp}.pdf`);
};
