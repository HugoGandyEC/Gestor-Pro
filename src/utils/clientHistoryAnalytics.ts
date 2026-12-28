import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Client,
  CompanySettings,
  DirectSale,
  Employee,
  PaymentMethod,
  PaymentReceipt,
  ServiceOrder,
  WarrantyPolicy
} from '../types';
import {
  computeAbsorbedCardFees,
  computeServiceOrderFinancials,
  isServiceOrderReceivable
} from './financialHelpers';
import {
  calculateServiceOrderFinancials,
  resolveServiceOrderWarrantyTerm
} from './pixBrCode';
import { getServiceOrderStatusMeta } from './serviceOrderStatus';

export interface ClientOrderAnalyticsRow {
  order: ServiceOrder;
  technicianName: string;
  statusLabel: string;
  openDate: string;
  forecastDate: string;
  completionDate?: string;
  warrantyDays: number;
  warrantyExpiresAt?: string;
  warrantyPolicyName: string;
  warrantyStatus: 'ativa' | 'vencendo' | 'expirada' | 'aguardando';
  warrantyDaysRemaining: number | null;
  grossServices: number;
  grossParts: number;
  visitFee: number;
  grossSubtotal: number;
  discountLoss: number;
  netTotal: number;
  partsCost: number;
  estimatedLaborCost: number;
  generalCost: number;
  estimatedTaxServices: number;
  estimatedTaxParts: number;
  totalTaxes: number;
  cardFees: number;
  totalPaid: number;
  remainingBalance: number;
  overdueAmount: number;
  isCancelled: boolean;
  isBudget: boolean;
  cancelledLoss: number;
  netProfit: number;
  profitMarginPercent: number;
  operatingLoss: number;
}

export interface ClientSaleAnalyticsRow {
  sale: DirectSale;
  date: string;
  grossSubtotal: number;
  discountLoss: number;
  netTotal: number;
  partsCost: number;
  estimatedTaxes: number;
  cardFees: number;
  totalPaid: number;
  remainingBalance: number;
  isCancelled: boolean;
  cancelledLoss: number;
  netProfit: number;
  profitMarginPercent: number;
  operatingLoss: number;
}

export interface ClientFinancialInstallmentRow {
  id: string;
  sourceType: 'os' | 'venda';
  sourceCode: string;
  sourceId: string;
  clientName: string;
  label: string;
  method: PaymentMethod;
  methodLabel: string;
  cardBrand?: string;
  installments?: number;
  dueDate?: string;
  paidAt?: string;
  status: 'pago' | 'pendente' | 'vencido';
  grossAmount: number;
  feeRatePercent: number;
  feeAmount: number;
  absorptionMode: 'assumir' | 'repassar';
  netAmount: number;
}

export interface ClientDetailedAnalyticsSummary {
  orders: ClientOrderAnalyticsRow[];
  sales: ClientSaleAnalyticsRow[];
  installments: ClientFinancialInstallmentRow[];
  receipts: PaymentReceipt[];
  // Contadores
  totalOrdersCount: number;
  finishedOrdersCount: number;
  openOrdersCount: number;
  budgetOrdersCount: number;
  cancelledOrdersCount: number;
  salesCount: number;
  // Receitas
  grossOrdersRevenue: number;
  grossSalesRevenue: number;
  totalGrossRevenue: number;
  netOrdersRevenue: number;
  netSalesRevenue: number;
  totalNetRevenue: number;
  // Custos
  totalPartsCost: number;
  totalLaborCost: number;
  totalGeneralCosts: number;
  // Impostos
  totalTaxServices: number;
  totalTaxGoods: number;
  totalTaxes: number;
  // Taxas
  totalCardFees: number;
  // Perdas
  totalDiscountLosses: number;
  totalCancelledLosses: number;
  totalOperatingLosses: number;
  totalOverdueAmount: number;
  totalLosses: number;
  // Lucro
  totalNetProfit: number;
  overallMarginPercent: number;
  // Financeiro
  totalReceivableBilled: number;
  totalPaid: number;
  totalPendingBalance: number;
  // Garantias
  activeWarrantiesCount: number;
  expiringSoonWarrantiesCount: number;
  expiredWarrantiesCount: number;
  pendingWarrantiesCount: number;
}

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Cartão de Crédito',
  cartao_debito: 'Cartão de Débito',
  boleto: 'Boleto Bancário',
  faturado_30d: 'Faturado 30d'
};

const formatBRL = (value: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number.isFinite(value) ? value : 0
  );

const formatDateBR = (iso?: string): string => {
  if (!iso) return '—';
  const clean = String(iso).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return iso;
  const [y, m, d] = clean.split('-');
  return `${d}/${m}/${y}`;
};

const getTodayIso = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const daysBetweenIso = (fromIso: string, toIso: string): number => {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
};

const estimateOrderLaborCost = (order: ServiceOrder, employee?: Employee): number => {
  const totalHours = (order.services || []).reduce(
    (sum, s) => sum + Math.max(0, Number(s.hours || 0)),
    0
  );
  if (totalHours <= 0 || !employee) return 0;
  const hourly =
    employee.hourlyRate && employee.hourlyRate > 0
      ? employee.hourlyRate
      : employee.baseSalary && employee.baseSalary > 0
      ? employee.baseSalary / 220
      : 0;
  return Number((totalHours * hourly).toFixed(2));
};

export function computeClientDetailedAnalytics(params: {
  clientId: string | 'all';
  clients: Client[];
  serviceOrders: ServiceOrder[];
  directSales: DirectSale[];
  paymentReceipts: PaymentReceipt[];
  employees: Employee[];
  warrantyPolicies: WarrantyPolicy[];
  companySettings: CompanySettings;
  getPaidAmountForSource: (sourceType: 'os' | 'venda', sourceId: string) => number;
  periodFilter?: 'all' | '30d' | '90d' | 'year' | string; // 'YYYY-MM'
  statusFilter?: 'all' | 'finished' | 'open' | 'budget' | 'cancelled';
}): ClientDetailedAnalyticsSummary {
  const {
    clientId,
    serviceOrders,
    directSales,
    paymentReceipts,
    employees,
    warrantyPolicies,
    companySettings,
    getPaidAmountForSource,
    periodFilter = 'all',
    statusFilter = 'all'
  } = params;

  const todayIso = getTodayIso();
  const matchesPeriod = (dateStr?: string): boolean => {
    if (!periodFilter || periodFilter === 'all') return true;
    const clean = String(dateStr || '').slice(0, 10);
    if (!clean) return false;
    if (/^\d{4}-\d{2}$/.test(periodFilter)) {
      return clean.startsWith(periodFilter);
    }
    if (periodFilter === 'year') {
      return clean.startsWith(todayIso.slice(0, 4));
    }
    const diff = daysBetweenIso(clean, todayIso);
    if (periodFilter === '30d') return diff >= 0 && diff <= 30;
    if (periodFilter === '90d') return diff >= 0 && diff <= 90;
    return true;
  };

  const scopedOrders = serviceOrders.filter(os => {
    if (clientId !== 'all' && os.clientId !== clientId) return false;
    if (!matchesPeriod(os.completionDate || os.openDate)) return false;
    if (statusFilter === 'finished') {
      return os.status === 'entregue_finalizada' || os.status === 'concluida_aguardando_retirada';
    }
    if (statusFilter === 'open') {
      return os.status === 'aprovada_em_andamento' || os.status === 'aguardando_pecas';
    }
    if (statusFilter === 'budget') {
      return os.status === 'orcamento_aberto' || os.status === 'aguardando_aprovacao';
    }
    if (statusFilter === 'cancelled') {
      return os.status === 'cancelada';
    }
    return true;
  });

  const scopedSales = directSales.filter(sale => {
    if (clientId !== 'all' && sale.clientId !== clientId) return false;
    if (!matchesPeriod(sale.date)) return false;
    if (statusFilter === 'cancelled') return sale.status === 'cancelada';
    if (statusFilter === 'budget') return false;
    return true;
  });

  const scopedReceipts = paymentReceipts.filter(rec => {
    if (rec.cancelled) return false;
    if (clientId !== 'all' && rec.clientId !== clientId) return false;
    if (!matchesPeriod(rec.createdAt)) return false;
    return true;
  });

  const installments: ClientFinancialInstallmentRow[] = [];

  const orderRows: ClientOrderAnalyticsRow[] = scopedOrders
    .map(order => {
      const emp = employees.find(e => e.id === order.employeeId);
      const technicianName = emp?.name || 'Equipe Técnica';
      const statusMeta = getServiceOrderStatusMeta(order.status);
      const isCancelled = order.status === 'cancelada';
      const isBudget =
        order.status === 'orcamento_aberto' || order.status === 'aguardando_aprovacao';

      const breakdown = computeServiceOrderFinancials(order);
      const paidFromReceipts = getPaidAmountForSource('os', order.id);
      const liveFin = calculateServiceOrderFinancials(order, paidFromReceipts);
      const warrantyInfo = resolveServiceOrderWarrantyTerm(
        order,
        warrantyPolicies,
        companySettings
      );

      let warrantyStatus: ClientOrderAnalyticsRow['warrantyStatus'] = 'aguardando';
      let warrantyDaysRemaining: number | null = null;
      if (
        !isCancelled &&
        !isBudget &&
        (order.status === 'entregue_finalizada' ||
          order.status === 'concluida_aguardando_retirada') &&
        warrantyInfo.expiresAt
      ) {
        const diffDays = daysBetweenIso(todayIso, warrantyInfo.expiresAt);
        warrantyDaysRemaining = diffDays;
        if (diffDays < 0) warrantyStatus = 'expirada';
        else if (diffDays <= 15) warrantyStatus = 'vencendo';
        else warrantyStatus = 'ativa';
      }

      const estimatedLaborCost =
        isCancelled || isBudget ? 0 : estimateOrderLaborCost(order, emp);
      const partsCost = isCancelled || isBudget ? 0 : breakdown.partsCost;
      const generalCost = Number((partsCost + estimatedLaborCost).toFixed(2));

      // Tributos estimados alinhados ao DRE / Fechamento Fiscal (6% Serviços | 4% Peças)
      const estimatedTaxServices =
        isCancelled || isBudget
          ? 0
          : Number((breakdown.netServicesAndVisit * 0.06).toFixed(2));
      const estimatedTaxParts =
        isCancelled || isBudget
          ? 0
          : Number((breakdown.netParts * 0.04).toFixed(2));
      const totalTaxes = Number((estimatedTaxServices + estimatedTaxParts).toFixed(2));
      const cardFees = isCancelled || isBudget ? 0 : breakdown.absorbedCardFees;

      const netProfit =
        isCancelled || isBudget
          ? 0
          : Number((breakdown.netTotal - generalCost - totalTaxes - cardFees).toFixed(2));
      const profitMarginPercent =
        !isCancelled && !isBudget && breakdown.netTotal > 0
          ? Number(((netProfit / breakdown.netTotal) * 100).toFixed(1))
          : 0;
      const operatingLoss = netProfit < 0 ? Math.abs(netProfit) : 0;
      const cancelledLoss = isCancelled ? breakdown.grossSubtotal : 0;

      // Parcelas / vencimentos da OS
      let overdueAmount = 0;
      if (!isCancelled && !isBudget) {
        if (order.payments && order.payments.length > 0) {
          order.payments.forEach((p, idx) => {
            const isPaid = p.status === 'pago' || liveFin.isFullyPaid;
            const due = p.dueDate || order.forecastDate || order.openDate;
            const isOverdue = !isPaid && !!due && due.slice(0, 10) < todayIso;
            const amt = Number(p.amount || 0);
            if (isOverdue) overdueAmount += amt;

            const tipoLabel =
              p.entryType === 'entrada'
                ? 'Entrada'
                : p.entryType === 'parcela'
                ? `Parcela ${p.installmentNumber || idx + 1}${p.totalInstallments ? `/${p.totalInstallments}` : ''}`
                : 'Pagamento';

            installments.push({
              id: `${order.id}-${p.id || idx}`,
              sourceType: 'os',
              sourceCode: order.code,
              sourceId: order.id,
              clientName: order.clientName,
              label: `OS ${order.code} · ${tipoLabel}`,
              method: p.method,
              methodLabel: PAYMENT_METHOD_LABELS[p.method] || p.method,
              cardBrand: p.cardBrand,
              installments: p.installments,
              dueDate: due,
              paidAt: p.paidAt,
              status: isPaid ? 'pago' : isOverdue ? 'vencido' : 'pendente',
              grossAmount: amt,
              feeRatePercent: Number(p.ratePercentage || 0),
              feeAmount: Number(p.rateAmount || 0),
              absorptionMode: p.absorptionMode || 'assumir',
              netAmount: Number(p.netAmount ?? amt - Number(p.rateAmount || 0))
            });
          });
        } else if (liveFin.grandTotal > 0) {
          const isPaid = liveFin.isFullyPaid;
          const due = order.forecastDate || order.openDate;
          const isOverdue = !isPaid && !!due && due.slice(0, 10) < todayIso;
          if (isOverdue) overdueAmount += liveFin.remainingBalance;

          installments.push({
            id: `${order.id}-single`,
            sourceType: 'os',
            sourceCode: order.code,
            sourceId: order.id,
            clientName: order.clientName,
            label: `OS ${order.code} · Fatura Única`,
            method: order.paymentMethod || 'pix',
            methodLabel: PAYMENT_METHOD_LABELS[order.paymentMethod || 'pix'] || 'PIX',
            dueDate: due,
            paidAt: isPaid ? order.completionDate || order.openDate : undefined,
            status: isPaid ? 'pago' : isOverdue ? 'vencido' : 'pendente',
            grossAmount: liveFin.grandTotal,
            feeRatePercent: 0,
            feeAmount: 0,
            absorptionMode: 'assumir',
            netAmount: liveFin.grandTotal
          });
        }
      }

      return {
        order,
        technicianName,
        statusLabel: statusMeta.label,
        openDate: order.openDate,
        forecastDate: order.forecastDate,
        completionDate: order.completionDate,
        warrantyDays: warrantyInfo.days,
        warrantyExpiresAt: warrantyInfo.expiresAt,
        warrantyPolicyName: warrantyInfo.policyName,
        warrantyStatus,
        warrantyDaysRemaining,
        grossServices: breakdown.grossServices,
        grossParts: breakdown.grossParts,
        visitFee: breakdown.visitFee,
        grossSubtotal: breakdown.grossSubtotal,
        discountLoss: isCancelled ? 0 : breakdown.discount,
        netTotal: isCancelled || isBudget ? 0 : breakdown.netTotal,
        partsCost,
        estimatedLaborCost,
        generalCost,
        estimatedTaxServices,
        estimatedTaxParts,
        totalTaxes,
        cardFees,
        totalPaid: isCancelled ? 0 : liveFin.totalPaid,
        remainingBalance: isServiceOrderReceivable(order) ? liveFin.remainingBalance : 0,
        overdueAmount: Number(overdueAmount.toFixed(2)),
        isCancelled,
        isBudget,
        cancelledLoss,
        netProfit,
        profitMarginPercent,
        operatingLoss
      };
    })
    .sort((a, b) => (b.openDate || '').localeCompare(a.openDate || ''));

  const saleRows: ClientSaleAnalyticsRow[] = scopedSales
    .map(sale => {
      const isCancelled = sale.status === 'cancelada';
      const grossSubtotal = (sale.items || []).reduce(
        (sum, it) => sum + Number(it.price || 0) * Number(it.quantity || 1),
        0
      );
      const partsCost = isCancelled
        ? 0
        : (sale.items || []).reduce(
            (sum, it) => sum + Number(it.cost || 0) * Number(it.quantity || 1),
            0
          );
      const discountLoss = isCancelled ? 0 : Math.max(0, Number(sale.calculatedDiscount || 0));
      const netTotal = isCancelled ? 0 : Number(sale.total || Math.max(0, grossSubtotal - discountLoss));
      const estimatedTaxes = isCancelled ? 0 : Number((netTotal * 0.04).toFixed(2));
      const cardFees = isCancelled ? 0 : computeAbsorbedCardFees(sale.payments);

      const paidReceipts = getPaidAmountForSource('venda', sale.id);
      const totalPaid = isCancelled
        ? 0
        : sale.paymentStatus === 'pago'
        ? netTotal
        : Math.min(netTotal, paidReceipts);
      const remainingBalance = isCancelled ? 0 : Math.max(0, Number((netTotal - totalPaid).toFixed(2)));

      const netProfit = isCancelled
        ? 0
        : Number((netTotal - partsCost - estimatedTaxes - cardFees).toFixed(2));
      const profitMarginPercent =
        !isCancelled && netTotal > 0 ? Number(((netProfit / netTotal) * 100).toFixed(1)) : 0;
      const operatingLoss = netProfit < 0 ? Math.abs(netProfit) : 0;
      const cancelledLoss = isCancelled ? grossSubtotal || Number(sale.total || 0) : 0;

      if (!isCancelled) {
        const splits =
          sale.payments && sale.payments.length > 0
            ? sale.payments
            : [
                {
                  id: '1',
                  method: sale.paymentMethod || 'pix',
                  amount: netTotal,
                  netAmount: netTotal,
                  status: sale.paymentStatus === 'pago' ? ('pago' as const) : ('pendente' as const)
                }
              ];

        splits.forEach((p, idx) => {
          const isPaid = sale.paymentStatus === 'pago' || p.status === 'pago';
          const due = p.dueDate || sale.date;
          const isOverdue = !isPaid && !!due && due.slice(0, 10) < todayIso;
          installments.push({
            id: `sale-${sale.id}-${p.id || idx}`,
            sourceType: 'venda',
            sourceCode: sale.code,
            sourceId: sale.id,
            clientName: sale.clientName,
            label: `Venda ${sale.code}`,
            method: p.method,
            methodLabel: PAYMENT_METHOD_LABELS[p.method] || p.method,
            cardBrand: p.cardBrand,
            installments: p.installments,
            dueDate: due,
            paidAt: isPaid ? p.paidAt || sale.date : undefined,
            status: isPaid ? 'pago' : isOverdue ? 'vencido' : 'pendente',
            grossAmount: Number(p.amount || 0),
            feeRatePercent: Number(p.ratePercentage || 0),
            feeAmount: Number(p.rateAmount || 0),
            absorptionMode: p.absorptionMode || 'assumir',
            netAmount: Number(p.netAmount ?? Number(p.amount || 0) - Number(p.rateAmount || 0))
          });
        });
      }

      return {
        sale,
        date: sale.date,
        grossSubtotal: Number(grossSubtotal.toFixed(2)),
        discountLoss: Number(discountLoss.toFixed(2)),
        netTotal: Number(netTotal.toFixed(2)),
        partsCost: Number(partsCost.toFixed(2)),
        estimatedTaxes,
        cardFees,
        totalPaid: Number(totalPaid.toFixed(2)),
        remainingBalance,
        isCancelled,
        cancelledLoss: Number(cancelledLoss.toFixed(2)),
        netProfit,
        profitMarginPercent,
        operatingLoss
      };
    })
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  installments.sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || ''));

  const validOrders = orderRows.filter(r => !r.isCancelled && !r.isBudget);
  const validSales = saleRows.filter(s => !s.isCancelled);

  const grossOrdersRevenue = validOrders.reduce((s, r) => s + r.grossSubtotal, 0);
  const grossSalesRevenue = validSales.reduce((s, r) => s + r.grossSubtotal, 0);
  const totalGrossRevenue = grossOrdersRevenue + grossSalesRevenue;

  const netOrdersRevenue = validOrders.reduce((s, r) => s + r.netTotal, 0);
  const netSalesRevenue = validSales.reduce((s, r) => s + r.netTotal, 0);
  const totalNetRevenue = netOrdersRevenue + netSalesRevenue;

  const totalPartsCost =
    validOrders.reduce((s, r) => s + r.partsCost, 0) +
    validSales.reduce((s, r) => s + r.partsCost, 0);
  const totalLaborCost = validOrders.reduce((s, r) => s + r.estimatedLaborCost, 0);
  const totalGeneralCosts = totalPartsCost + totalLaborCost;

  const totalTaxServices = validOrders.reduce((s, r) => s + r.estimatedTaxServices, 0);
  const totalTaxGoods =
    validOrders.reduce((s, r) => s + r.estimatedTaxParts, 0) +
    validSales.reduce((s, r) => s + r.estimatedTaxes, 0);
  const totalTaxes = totalTaxServices + totalTaxGoods;

  const totalCardFees =
    validOrders.reduce((s, r) => s + r.cardFees, 0) +
    validSales.reduce((s, r) => s + r.cardFees, 0);

  const totalDiscountLosses =
    validOrders.reduce((s, r) => s + r.discountLoss, 0) +
    validSales.reduce((s, r) => s + r.discountLoss, 0);
  const totalCancelledLosses =
    orderRows.reduce((s, r) => s + r.cancelledLoss, 0) +
    saleRows.reduce((s, r) => s + r.cancelledLoss, 0);
  const totalOperatingLosses =
    validOrders.reduce((s, r) => s + r.operatingLoss, 0) +
    validSales.reduce((s, r) => s + r.operatingLoss, 0);
  const totalOverdueAmount = installments
    .filter(i => i.status === 'vencido')
    .reduce((s, i) => s + i.grossAmount, 0);
  const totalLosses = totalDiscountLosses + totalCancelledLosses + totalOperatingLosses;

  const totalNetProfit =
    validOrders.reduce((s, r) => s + r.netProfit, 0) +
    validSales.reduce((s, r) => s + r.netProfit, 0);
  const overallMarginPercent =
    totalNetRevenue > 0 ? Number(((totalNetProfit / totalNetRevenue) * 100).toFixed(1)) : 0;

  const totalReceivableBilled = totalNetRevenue;
  const totalPaid =
    orderRows.reduce((s, r) => s + r.totalPaid, 0) +
    saleRows.reduce((s, r) => s + r.totalPaid, 0);
  const totalPendingBalance =
    orderRows.reduce((s, r) => s + r.remainingBalance, 0) +
    saleRows.reduce((s, r) => s + r.remainingBalance, 0);

  return {
    orders: orderRows,
    sales: saleRows,
    installments,
    receipts: scopedReceipts,
    totalOrdersCount: orderRows.length,
    finishedOrdersCount: orderRows.filter(
      r =>
        r.order.status === 'entregue_finalizada' ||
        r.order.status === 'concluida_aguardando_retirada'
    ).length,
    openOrdersCount: orderRows.filter(
      r =>
        r.order.status === 'aprovada_em_andamento' ||
        r.order.status === 'aguardando_pecas'
    ).length,
    budgetOrdersCount: orderRows.filter(r => r.isBudget).length,
    cancelledOrdersCount: orderRows.filter(r => r.isCancelled).length,
    salesCount: validSales.length,
    grossOrdersRevenue: Number(grossOrdersRevenue.toFixed(2)),
    grossSalesRevenue: Number(grossSalesRevenue.toFixed(2)),
    totalGrossRevenue: Number(totalGrossRevenue.toFixed(2)),
    netOrdersRevenue: Number(netOrdersRevenue.toFixed(2)),
    netSalesRevenue: Number(netSalesRevenue.toFixed(2)),
    totalNetRevenue: Number(totalNetRevenue.toFixed(2)),
    totalPartsCost: Number(totalPartsCost.toFixed(2)),
    totalLaborCost: Number(totalLaborCost.toFixed(2)),
    totalGeneralCosts: Number(totalGeneralCosts.toFixed(2)),
    totalTaxServices: Number(totalTaxServices.toFixed(2)),
    totalTaxGoods: Number(totalTaxGoods.toFixed(2)),
    totalTaxes: Number(totalTaxes.toFixed(2)),
    totalCardFees: Number(totalCardFees.toFixed(2)),
    totalDiscountLosses: Number(totalDiscountLosses.toFixed(2)),
    totalCancelledLosses: Number(totalCancelledLosses.toFixed(2)),
    totalOperatingLosses: Number(totalOperatingLosses.toFixed(2)),
    totalOverdueAmount: Number(totalOverdueAmount.toFixed(2)),
    totalLosses: Number(totalLosses.toFixed(2)),
    totalNetProfit: Number(totalNetProfit.toFixed(2)),
    overallMarginPercent,
    totalReceivableBilled: Number(totalReceivableBilled.toFixed(2)),
    totalPaid: Number(totalPaid.toFixed(2)),
    totalPendingBalance: Number(totalPendingBalance.toFixed(2)),
    activeWarrantiesCount: orderRows.filter(r => r.warrantyStatus === 'ativa').length,
    expiringSoonWarrantiesCount: orderRows.filter(r => r.warrantyStatus === 'vencendo').length,
    expiredWarrantiesCount: orderRows.filter(r => r.warrantyStatus === 'expirada').length,
    pendingWarrantiesCount: orderRows.filter(
      r => !r.isCancelled && !r.isBudget && r.warrantyStatus === 'aguardando'
    ).length
  };
}

export function exportClientDossierPdf(params: {
  client: Client | null;
  summary: ClientDetailedAnalyticsSummary;
  company: CompanySettings;
  periodLabel: string;
}): void {
  const { client, summary, company, periodLabel } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;

  const companyName = company.tradeName || company.companyName || 'FIRE GESTÃO';
  const subjectName = client ? client.name : 'Todos os Clientes (Consolidado)';
  const safeSlug = (client ? client.name : 'Consolidado')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  doc.setFillColor(83, 56, 62);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`DOSSIÊ COMPLETO DO CLIENTE · ${companyName.toUpperCase()}`, margin, 10.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Cliente: ${subjectName}${client?.document ? ` (${client.document})` : ''}  |  Período: ${periodLabel}  |  Emitido: ${new Date().toLocaleString('pt-BR')}`,
    margin,
    17.5
  );

  // DRE Resumido do Cliente
  autoTable(doc, {
    startY: 28,
    margin: { left: margin, right: margin },
    head: [
      [
        'Receita Líquida',
        'Custos Gerais',
        'Impostos Est.',
        'Taxas Cartão',
        'Perdas (Desc/Canc)',
        'Lucro Líquido',
        'Margem',
        'Pago / Pendente'
      ]
    ],
    body: [
      [
        formatBRL(summary.totalNetRevenue),
        formatBRL(summary.totalGeneralCosts),
        formatBRL(summary.totalTaxes),
        formatBRL(summary.totalCardFees),
        formatBRL(summary.totalLosses),
        formatBRL(summary.totalNetProfit),
        `${summary.overallMarginPercent.toFixed(1)}%`,
        `${formatBRL(summary.totalPaid)} / ${formatBRL(summary.totalPendingBalance)}`
      ]
    ],
    styles: { fontSize: 8, halign: 'center', cellPadding: 2.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' }
  });

  const afterKpiY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 48;

  // Tabela de OS
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Histórico Detalhado de Ordens de Serviço (${summary.orders.length})`, margin, afterKpiY + 7);

  autoTable(doc, {
    startY: afterKpiY + 10,
    margin: { left: margin, right: margin, bottom: 14 },
    head: [
      [
        'OS Nº',
        'Abertura / Entrega',
        'Status',
        'Equipamento',
        'Receita Líq.',
        'Custos',
        'Impostos',
        'Taxas',
        'Perdas',
        'Lucro',
        'Garantia',
        'Saldo'
      ]
    ],
    body:
      summary.orders.length > 0
        ? summary.orders.map(r => [
            r.order.code,
            `${formatDateBR(r.openDate)}\n${r.completionDate ? formatDateBR(r.completionDate) : 'Em aberto'}`,
            r.statusLabel,
            r.order.equipmentType || r.order.description?.slice(0, 26) || '—',
            formatBRL(r.netTotal),
            formatBRL(r.generalCost),
            formatBRL(r.totalTaxes),
            formatBRL(r.cardFees),
            formatBRL(r.discountLoss + r.cancelledLoss + r.operatingLoss),
            `${formatBRL(r.netProfit)} (${r.profitMarginPercent.toFixed(0)}%)`,
            r.warrantyExpiresAt
              ? `${r.warrantyDays}d · ${formatDateBR(r.warrantyExpiresAt)}`
              : `${r.warrantyDays}d`,
            formatBRL(r.remainingBalance)
          ])
        : [['—', 'Nenhuma OS no período', '', '', '', '', '', '', '', '', '', '']],
    styles: { fontSize: 7.2, cellPadding: 1.8, textColor: [30, 41, 59] },
    headStyles: { fillColor: [83, 56, 62], textColor: 255, fontStyle: 'bold', fontSize: 7.4 },
    alternateRowStyles: { fillColor: [248, 250, 252] }
  });

  const totalPages = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Página ${i} de ${totalPages}`, pageWidth - margin, pageHeight - 6, {
      align: 'right'
    });
  }

  doc.save(`Historico-Cliente-${safeSlug || 'Geral'}-${getTodayIso()}.pdf`);
}
