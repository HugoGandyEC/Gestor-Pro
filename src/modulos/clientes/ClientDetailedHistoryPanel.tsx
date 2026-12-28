import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  CreditCard,
  DollarSign,
  Download,
  FileText,
  Landmark,
  Percent,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  UserSquare2,
  Wrench
} from 'lucide-react';
import { useApp, formatBRL, formatDateBR } from '../../context/AppContext';
import {
  computeClientDetailedAnalytics,
  exportClientDossierPdf
} from '../../utils/clientHistoryAnalytics';
import { getAvailableMonths } from '../../utils/financialHelpers';
import { downloadServiceOrderPdf } from '../../utils/documentPdfGenerators';
import { downloadReceiptPdf } from '../../utils/receiptPdfGenerator';

type DossierSection = 'overview' | 'orders' | 'warranties' | 'costs_losses' | 'financial';

interface ClientDetailedHistoryPanelProps {
  selectedClientId: string | 'all';
  onSelectClientId: (id: string | 'all') => void;
}

export const ClientDetailedHistoryPanel: React.FC<ClientDetailedHistoryPanelProps> = ({
  selectedClientId,
  onSelectClientId
}) => {
  const {
    clients,
    serviceOrders,
    directSales,
    paymentReceipts,
    employees,
    warrantyPolicies,
    companySettings,
    getPaidAmountForSource
  } = useApp();

  const [section, setSection] = useState<DossierSection>('overview');
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'finished' | 'open' | 'budget' | 'cancelled'>('all');
  const [clientQuickSearch, setClientQuickSearch] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  const selectedClient = useMemo(
    () => (selectedClientId === 'all' ? null : clients.find(c => c.id === selectedClientId) || null),
    [clients, selectedClientId]
  );

  const availableMonths = useMemo(
    () =>
      getAvailableMonths('', [
        ...serviceOrders.map(o => o.completionDate || o.openDate),
        ...directSales.map(s => s.date)
      ]),
    [serviceOrders, directSales]
  );

  const filteredClientsForSelect = useMemo(() => {
    const q = clientQuickSearch.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      c =>
        c.name.toLowerCase().includes(q) ||
        (c.tradeName || '').toLowerCase().includes(q) ||
        (c.document || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q)
    );
  }, [clients, clientQuickSearch]);

  const summary = useMemo(
    () =>
      computeClientDetailedAnalytics({
        clientId: selectedClientId,
        clients,
        serviceOrders,
        directSales,
        paymentReceipts,
        employees,
        warrantyPolicies,
        companySettings,
        getPaidAmountForSource,
        periodFilter,
        statusFilter
      }),
    [
      selectedClientId,
      clients,
      serviceOrders,
      directSales,
      paymentReceipts,
      employees,
      warrantyPolicies,
      companySettings,
      getPaidAmountForSource,
      periodFilter,
      statusFilter
    ]
  );

  // Ranking por cliente para visão consolidada
  const clientRanking = useMemo(() => {
    if (selectedClientId !== 'all') return [];
    return clients
      .map(c => {
        const res = computeClientDetailedAnalytics({
          clientId: c.id,
          clients,
          serviceOrders,
          directSales,
          paymentReceipts,
          employees,
          warrantyPolicies,
          companySettings,
          getPaidAmountForSource,
          periodFilter,
          statusFilter
        });
        return { client: c, res };
      })
      .filter(item => item.res.totalOrdersCount > 0 || item.res.salesCount > 0)
      .sort((a, b) => b.res.totalNetRevenue - a.res.totalNetRevenue);
  }, [
    selectedClientId,
    clients,
    serviceOrders,
    directSales,
    paymentReceipts,
    employees,
    warrantyPolicies,
    companySettings,
    getPaidAmountForSource,
    periodFilter,
    statusFilter
  ]);

  const periodLabel =
    periodFilter === 'all'
      ? 'Todo o Histórico'
      : periodFilter === '30d'
      ? 'Últimos 30 dias'
      : periodFilter === '90d'
      ? 'Últimos 90 dias'
      : periodFilter === 'year'
      ? `Ano ${new Date().getFullYear()}`
      : availableMonths.find(m => m.value === periodFilter)?.label || periodFilter;

  const warrantyBadge = (status: 'ativa' | 'vencendo' | 'expirada' | 'aguardando') => {
    if (status === 'ativa') {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    }
    if (status === 'vencendo') {
      return 'bg-amber-50 text-amber-800 border-amber-200';
    }
    if (status === 'expirada') {
      return 'bg-rose-50 text-rose-700 border-rose-200';
    }
    return 'bg-slate-100 text-slate-600 border-slate-200';
  };

  const warrantyLabel = (
    status: 'ativa' | 'vencendo' | 'expirada' | 'aguardando',
    daysRemaining: number | null
  ) => {
    if (status === 'ativa') return `Ativa (${daysRemaining}d rest.)`;
    if (status === 'vencendo') return `Vence em ${daysRemaining}d`;
    if (status === 'expirada') return `Expirada há ${Math.abs(daysRemaining || 0)}d`;
    return 'Aguardando Entrega';
  };

  return (
    <div className="space-y-5">
      {/* Barra de Seleção do Cliente & Filtros */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Filtrar Cliente
              </label>
              <input
                type="text"
                value={clientQuickSearch}
                onChange={(e) => setClientQuickSearch(e.target.value)}
                placeholder="Pesquisar nome ou CPF/CNPJ..."
                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#53383e]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Cliente Selecionado
              </label>
              <select
                value={selectedClientId}
                onChange={(e) => {
                  onSelectClientId(e.target.value as string | 'all');
                  setExpandedOrderId(null);
                }}
                className="w-full px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#53383e] cursor-pointer"
              >
                <option value="all">Todos os Clientes (Visão Consolidada · {clients.length})</option>
                {filteredClientsForSelect.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.document ? ` · ${c.document}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Período
              </label>
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer"
              >
                <option value="all">Todo o Histórico</option>
                <option value="30d">Últimos 30 dias</option>
                <option value="90d">Últimos 90 dias</option>
                <option value="year">Ano Atual ({new Date().getFullYear()})</option>
                {availableMonths.map(m => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Status das OS
              </label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="w-full px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer"
              >
                <option value="all">Todas as OS</option>
                <option value="finished">Concluídas / Entregues</option>
                <option value="open">Em Andamento / Aguardando Peças</option>
                <option value="budget">Orçamentos</option>
                <option value="cancelled">Canceladas</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              exportClientDossierPdf({
                client: selectedClient,
                summary,
                company: companySettings,
                periodLabel
              })
            }
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#53383e] hover:bg-[#432c32] rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar Dossiê PDF</span>
          </button>
        </div>

        {/* Cartão do Cliente Selecionado */}
        {selectedClient && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-[#f6eff1] text-[#53383e] border border-[#d8d8d8]">
                <UserSquare2 className="w-4 h-4" />
              </div>
              <div>
                <div className="font-bold text-slate-900">
                  {selectedClient.name}
                  {selectedClient.tradeName ? (
                    <span className="font-normal text-slate-500"> · {selectedClient.tradeName}</span>
                  ) : null}
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {selectedClient.document || 'Sem CPF/CNPJ'} · {selectedClient.phone || 'Sem telefone'} ·{' '}
                  {[selectedClient.city, selectedClient.state].filter(Boolean).join('/') || 'Sem cidade'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold">
                Cadastro: {formatDateBR(selectedClient.createdAt)}
              </span>
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                {summary.totalOrdersCount} OS · {summary.salesCount} Venda(s)
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 8 KPI Cards Executivos */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Faturamento Líquido</span>
            <DollarSign className="w-4 h-4 text-slate-600" />
          </div>
          <div className="text-xl font-black font-mono text-slate-900 mt-1.5 tabular-nums">
            {formatBRL(summary.totalNetRevenue)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Bruto: {formatBRL(summary.totalGrossRevenue)} · {summary.finishedOrdersCount} OS finaliz.
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Lucro Líquido Real</span>
            {summary.totalNetProfit >= 0 ? (
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-600" />
            )}
          </div>
          <div
            className={`text-xl font-black font-mono mt-1.5 tabular-nums ${
              summary.totalNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatBRL(summary.totalNetProfit)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Margem Líquida:{' '}
            <strong className={summary.overallMarginPercent >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
              {summary.overallMarginPercent.toFixed(1)}%
            </strong>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Custos Gerais</span>
            <Wrench className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl font-black font-mono text-amber-700 mt-1.5 tabular-nums">
            {formatBRL(summary.totalGeneralCosts)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Peças: {formatBRL(summary.totalPartsCost)} · M.O.: {formatBRL(summary.totalLaborCost)}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Impostos & Taxas</span>
            <Landmark className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-xl font-black font-mono text-indigo-700 mt-1.5 tabular-nums">
            {formatBRL(summary.totalTaxes + summary.totalCardFees)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Impostos: {formatBRL(summary.totalTaxes)} · Taxas: {formatBRL(summary.totalCardFees)}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Perdas (Desc. / Canc. / Prej.)</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-xl font-black font-mono text-rose-700 mt-1.5 tabular-nums">
            {formatBRL(summary.totalLosses)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Desc.: {formatBRL(summary.totalDiscountLosses)} · Canc.: {formatBRL(summary.totalCancelledLosses)}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Garantias</span>
            <ShieldCheck className="w-4 h-4 text-purple-600" />
          </div>
          <div className="text-xl font-black font-mono text-purple-700 mt-1.5 tabular-nums">
            {summary.activeWarrantiesCount + summary.expiringSoonWarrantiesCount} Ativa(s)
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Vencendo: {summary.expiringSoonWarrantiesCount} · Expiradas: {summary.expiredWarrantiesCount}
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Financeiro · Recebido</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-black font-mono text-emerald-700 mt-1.5 tabular-nums">
            {formatBRL(summary.totalPaid)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {summary.receipts.length} recibo(s) emitido(s)
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Financeiro · A Receber</span>
            <CreditCard className="w-4 h-4 text-rose-600" />
          </div>
          <div
            className={`text-xl font-black font-mono mt-1.5 tabular-nums ${
              summary.totalPendingBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {formatBRL(summary.totalPendingBalance)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {summary.totalOverdueAmount > 0
              ? `Em atraso: ${formatBRL(summary.totalOverdueAmount)}`
              : 'Sem parcelas vencidas'}
          </div>
        </div>
      </div>

      {/* Menu Interno do Histórico Detalhado */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200">
        {[
          { id: 'overview' as DossierSection, label: 'DRE & Resumo Geral', icon: BarChart3 },
          { id: 'orders' as DossierSection, label: `Histórico de OS (${summary.orders.length})`, icon: ClipboardList },
          { id: 'warranties' as DossierSection, label: `Garantias (${summary.orders.filter(o => !o.isCancelled && !o.isBudget).length})`, icon: ShieldCheck },
          { id: 'costs_losses' as DossierSection, label: 'Custos, Perdas, Impostos & Taxas', icon: Percent },
          { id: 'financial' as DossierSection, label: `Financeiro Completo (${summary.installments.length})`, icon: Receipt }
        ].map(tab => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-[#53383e] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SEÇÃO 1: DRE & RESUMO GERAL */}
      {section === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800 uppercase tracking-wider">
                Demonstrativo de Resultados (DRE) {selectedClient ? `· ${selectedClient.name}` : '· Consolidado'}
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="px-4 py-2.5 flex justify-between">
                  <span className="text-slate-600">(+) Receita Bruta de Ordens de Serviço</span>
                  <span className="font-mono font-semibold text-slate-900">{formatBRL(summary.grossOrdersRevenue)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between">
                  <span className="text-slate-600">(+) Receita Bruta de Vendas Diretas</span>
                  <span className="font-mono font-semibold text-slate-900">{formatBRL(summary.grossSalesRevenue)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between text-rose-700">
                  <span>(-) Descontos Concedidos (Perda Comercial)</span>
                  <span className="font-mono font-semibold">-{formatBRL(summary.totalDiscountLosses)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between bg-slate-50 font-bold text-slate-900">
                  <span>(=) Receita Líquida Faturada</span>
                  <span className="font-mono">{formatBRL(summary.totalNetRevenue)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between text-amber-800">
                  <span>(-) Custo de Peças e Produtos (CMV)</span>
                  <span className="font-mono font-semibold">-{formatBRL(summary.totalPartsCost)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between text-amber-800">
                  <span>(-) Custos Gerais / Mão de Obra Técnica Estimada</span>
                  <span className="font-mono font-semibold">-{formatBRL(summary.totalLaborCost)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between text-indigo-700">
                  <span>(-) Impostos Estimados (ISS 6% Srv · ICMS 4% Peças)</span>
                  <span className="font-mono font-semibold">-{formatBRL(summary.totalTaxes)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between text-indigo-700">
                  <span>(-) Custos de Taxas (Cartão / Maquininha Absorvidas)</span>
                  <span className="font-mono font-semibold">-{formatBRL(summary.totalCardFees)}</span>
                </div>
                <div
                  className={`px-4 py-3 flex justify-between font-black text-sm ${
                    summary.totalNetProfit >= 0
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-rose-50 text-rose-800'
                  }`}
                >
                  <span>(=) LUCRO LÍQUIDO REAL ({summary.overallMarginPercent.toFixed(1)}%)</span>
                  <span className="font-mono">{formatBRL(summary.totalNetProfit)}</span>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs space-y-4">
              <div className="font-bold text-xs text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2">
                Indicadores Operacionais, Perdas & Garantias
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">OS Finalizadas / Em Aberto</div>
                  <div className="font-mono font-bold text-slate-900 text-sm mt-1">
                    {summary.finishedOrdersCount} / {summary.openOrdersCount}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Orçamentos: {summary.budgetOrdersCount} · Canceladas: {summary.cancelledOrdersCount}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-rose-50/70 border border-rose-200">
                  <div className="text-rose-700 font-semibold">Receita Perdida (Cancelamentos)</div>
                  <div className="font-mono font-bold text-rose-800 text-sm mt-1">
                    {formatBRL(summary.totalCancelledLosses)}
                  </div>
                  <div className="text-[11px] text-rose-600 mt-0.5">
                    Prejuízo operacional: {formatBRL(summary.totalOperatingLosses)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-purple-50/70 border border-purple-200">
                  <div className="text-purple-800 font-semibold">Cobertura de Garantias</div>
                  <div className="font-mono font-bold text-purple-900 text-sm mt-1">
                    {summary.activeWarrantiesCount} Ativas · {summary.expiringSoonWarrantiesCount} Vencendo
                  </div>
                  <div className="text-[11px] text-purple-700 mt-0.5">
                    Expiradas: {summary.expiredWarrantiesCount} · Aguard.: {summary.pendingWarrantiesCount}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
                  <div className="text-emerald-800 font-semibold">Taxa de Adimplência</div>
                  <div className="font-mono font-bold text-emerald-900 text-sm mt-1">
                    {summary.totalReceivableBilled > 0
                      ? `${Math.min(100, (summary.totalPaid / summary.totalReceivableBilled) * 100).toFixed(1)}%`
                      : '100%'}
                  </div>
                  <div className="text-[11px] text-emerald-700 mt-0.5">
                    Pago: {formatBRL(summary.totalPaid)} de {formatBRL(summary.totalReceivableBilled)}
                  </div>
                </div>
              </div>

              {/* Barra de composição do faturamento */}
              {summary.totalNetRevenue > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <div className="text-[11px] font-bold text-slate-600">
                    Composição da Receita Líquida ({formatBRL(summary.totalNetRevenue)})
                  </div>
                  <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden flex">
                    <div
                      className="bg-amber-500 h-full"
                      style={{ width: `${Math.min(100, (summary.totalGeneralCosts / summary.totalNetRevenue) * 100)}%` }}
                      title={`Custos Gerais: ${formatBRL(summary.totalGeneralCosts)}`}
                    />
                    <div
                      className="bg-indigo-500 h-full"
                      style={{ width: `${Math.min(100, ((summary.totalTaxes + summary.totalCardFees) / summary.totalNetRevenue) * 100)}%` }}
                      title={`Impostos + Taxas: ${formatBRL(summary.totalTaxes + summary.totalCardFees)}`}
                    />
                    <div
                      className="bg-emerald-500 h-full"
                      style={{ width: `${Math.max(0, Math.min(100, (summary.totalNetProfit / summary.totalNetRevenue) * 100))}%` }}
                      title={`Lucro Líquido: ${formatBRL(summary.totalNetProfit)}`}
                    />
                  </div>
                  <div className="flex flex-wrap gap-3 text-[10px] text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> Custos Gerais
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500 inline-block" /> Impostos & Taxas
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" /> Lucro Líquido
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Ranking de Clientes quando em Visão Consolidada */}
          {selectedClientId === 'all' && clientRanking.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="font-bold text-xs text-slate-800 uppercase tracking-wider">
                  Resumo por Cliente (clique para abrir o dossiê individual)
                </span>
                <span className="text-[11px] text-slate-500">{clientRanking.length} cliente(s) com movimentação</span>
              </div>
              <div className="overflow-x-auto">
                <table className="dense-table text-left text-xs">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th className="text-center">OS / Vendas</th>
                      <th className="text-right">Receita Líq.</th>
                      <th className="text-right">Custos</th>
                      <th className="text-right">Impostos + Taxas</th>
                      <th className="text-right">Perdas</th>
                      <th className="text-right">Lucro Líq.</th>
                      <th className="text-right">A Receber</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientRanking.map(({ client, res }) => (
                      <tr
                        key={client.id}
                        onClick={() => onSelectClientId(client.id)}
                        className="dense-row cursor-pointer hover:bg-slate-50"
                      >
                        <td className="font-bold text-[#53383e]">{client.name}</td>
                        <td className="text-center font-mono">
                          {res.totalOrdersCount} OS · {res.salesCount} V
                        </td>
                        <td className="text-right font-mono font-semibold">{formatBRL(res.totalNetRevenue)}</td>
                        <td className="text-right font-mono text-amber-800">{formatBRL(res.totalGeneralCosts)}</td>
                        <td className="text-right font-mono text-indigo-700">
                          {formatBRL(res.totalTaxes + res.totalCardFees)}
                        </td>
                        <td className="text-right font-mono text-rose-700">{formatBRL(res.totalLosses)}</td>
                        <td
                          className={`text-right font-mono font-bold ${
                            res.totalNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatBRL(res.totalNetProfit)} ({res.overallMarginPercent.toFixed(0)}%)
                        </td>
                        <td
                          className={`text-right font-mono font-semibold ${
                            res.totalPendingBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatBRL(res.totalPendingBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SEÇÃO 2: HISTÓRICO DETALHADO DE OS */}
      {section === 'orders' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          {summary.orders.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              <ClipboardList className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              Nenhuma Ordem de Serviço encontrada para os filtros selecionados.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="dense-table text-left text-xs">
                <thead>
                  <tr>
                    <th>OS Nº / Cliente</th>
                    <th>Datas (Abert. / Entr.)</th>
                    <th>Status</th>
                    <th className="text-right">Receita Líq.</th>
                    <th className="text-right">Custos Gerais</th>
                    <th className="text-right">Impostos</th>
                    <th className="text-right">Taxas</th>
                    <th className="text-right">Perdas</th>
                    <th className="text-right">Lucro Líq.</th>
                    <th className="text-center">Garantia</th>
                    <th className="text-right">Saldo</th>
                    <th className="text-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.orders.map(row => {
                    const isExpanded = expandedOrderId === row.order.id;
                    const rowLosses = row.discountLoss + row.cancelledLoss + row.operatingLoss;
                    return (
                      <React.Fragment key={row.order.id}>
                        <tr className="dense-row">
                          <td>
                            <div className="font-mono font-bold text-slate-900">OS {row.order.code}</div>
                            {selectedClientId === 'all' && (
                              <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                                {row.order.clientName}
                              </div>
                            )}
                          </td>
                          <td className="font-mono text-[11px] text-slate-700">
                            <div>Ab: {formatDateBR(row.openDate)}</div>
                            <div className="text-slate-500">
                              {row.completionDate
                                ? `Ent: ${formatDateBR(row.completionDate)}`
                                : `Prev: ${formatDateBR(row.forecastDate)}`}
                            </div>
                          </td>
                          <td>
                            <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                              {row.statusLabel}
                            </span>
                          </td>
                          <td className="text-right font-mono font-semibold text-slate-900">
                            {formatBRL(row.netTotal)}
                          </td>
                          <td className="text-right font-mono text-amber-800">
                            {formatBRL(row.generalCost)}
                          </td>
                          <td className="text-right font-mono text-indigo-700">
                            {formatBRL(row.totalTaxes)}
                          </td>
                          <td className="text-right font-mono text-indigo-700">
                            {formatBRL(row.cardFees)}
                          </td>
                          <td className="text-right font-mono text-rose-700">
                            {rowLosses > 0 ? formatBRL(rowLosses) : '—'}
                          </td>
                          <td
                            className={`text-right font-mono font-bold ${
                              row.netProfit < 0
                                ? 'text-rose-700'
                                : row.netProfit > 0
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {formatBRL(row.netProfit)}
                            {!row.isCancelled && !row.isBudget && (
                              <div className="text-[10px] font-normal">
                                {row.profitMarginPercent.toFixed(1)}%
                              </div>
                            )}
                          </td>
                          <td className="text-center">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${warrantyBadge(
                                row.warrantyStatus
                              )}`}
                            >
                              {warrantyLabel(row.warrantyStatus, row.warrantyDaysRemaining)}
                            </span>
                          </td>
                          <td
                            className={`text-right font-mono font-semibold ${
                              row.remainingBalance > 0.01 ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {row.remainingBalance > 0.01 ? formatBRL(row.remainingBalance) : 'Quitada'}
                          </td>
                          <td className="text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  void downloadServiceOrderPdf({
                                    os: row.order,
                                    company: companySettings,
                                    technicianName: row.technicianName,
                                    paidFromReceipts: getPaidAmountForSource('os', row.order.id),
                                    warrantyPolicies,
                                    includeWarranty: false
                                  })
                                }
                                className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                                title={`Baixar PDF da OS ${row.order.code}`}
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setExpandedOrderId(isExpanded ? null : row.order.id)}
                                className="p-1.5 text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                                title="Expandir detalhes da OS"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={12} className="p-4">
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                                <div className="space-y-1.5">
                                  <div className="font-bold text-slate-800 uppercase text-[10px]">
                                    Equipamento, Técnico & Datas
                                  </div>
                                  <div>
                                    <strong>Equipamento:</strong> {row.order.equipmentType || '—'}{' '}
                                    {row.order.equipmentModel ? `· ${row.order.equipmentModel}` : ''}
                                    {row.order.equipmentSerial ? ` (S/N: ${row.order.equipmentSerial})` : ''}
                                  </div>
                                  <div>
                                    <strong>Técnico:</strong> {row.technicianName}
                                  </div>
                                  <div>
                                    <strong>Abertura:</strong> {formatDateBR(row.openDate)} ·{' '}
                                    <strong>Previsão:</strong> {formatDateBR(row.forecastDate)} ·{' '}
                                    <strong>Conclusão:</strong> {row.completionDate ? formatDateBR(row.completionDate) : 'Em aberto'}
                                  </div>
                                  <div>
                                    <strong>Garantia:</strong> {row.warrantyPolicyName} ({row.warrantyDays} dias
                                    {row.warrantyExpiresAt ? ` · até ${formatDateBR(row.warrantyExpiresAt)}` : ''})
                                  </div>
                                  <div className="text-slate-600 bg-white p-2 rounded border border-slate-200 mt-1">
                                    <strong>Diagnóstico / Descrição:</strong> {row.order.description || '—'}
                                  </div>
                                </div>

                                <div className="space-y-1.5">
                                  <div className="font-bold text-slate-800 uppercase text-[10px]">
                                    Serviços ({row.order.services?.length || 0}) & Peças ({row.order.parts?.length || 0})
                                  </div>
                                  <div className="bg-white rounded border border-slate-200 divide-y divide-slate-100 max-h-40 overflow-y-auto">
                                    {(row.order.services || []).map(s => (
                                      <div key={s.id} className="px-2.5 py-1.5 flex justify-between">
                                        <span>
                                          [SRV] {s.name} ({s.hours}h)
                                        </span>
                                        <span className="font-mono font-semibold">{formatBRL(s.price)}</span>
                                      </div>
                                    ))}
                                    {(row.order.parts || []).map(p => (
                                      <div key={p.id} className="px-2.5 py-1.5 flex justify-between">
                                        <span>
                                          [PEÇA] {p.name} ({p.quantity}x) · Custo: {formatBRL(p.cost * p.quantity)}
                                        </span>
                                        <span className="font-mono font-semibold">
                                          {formatBRL(p.price * p.quantity)}
                                        </span>
                                      </div>
                                    ))}
                                    {(row.order.services?.length || 0) === 0 &&
                                      (row.order.parts?.length || 0) === 0 && (
                                        <div className="px-2.5 py-2 text-slate-400">Sem itens cadastrados.</div>
                                      )}
                                  </div>
                                </div>

                                <div className="space-y-1.5">
                                  <div className="font-bold text-slate-800 uppercase text-[10px]">
                                    Memória de Cálculo (Lucro & Custos)
                                  </div>
                                  <div className="bg-white rounded border border-slate-200 p-2.5 space-y-1 font-mono text-[11px]">
                                    <div className="flex justify-between">
                                      <span>Subtotal Bruto:</span>
                                      <span>{formatBRL(row.grossSubtotal)}</span>
                                    </div>
                                    <div className="flex justify-between text-rose-700">
                                      <span>Desconto:</span>
                                      <span>-{formatBRL(row.discountLoss)}</span>
                                    </div>
                                    <div className="flex justify-between text-amber-800">
                                      <span>Custo Peças + M.O.:</span>
                                      <span>
                                        -{formatBRL(row.partsCost)} / -{formatBRL(row.estimatedLaborCost)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between text-indigo-700">
                                      <span>Impostos (ISS + ICMS):</span>
                                      <span>-{formatBRL(row.totalTaxes)}</span>
                                    </div>
                                    <div className="flex justify-between text-indigo-700">
                                      <span>Taxas de Cartão:</span>
                                      <span>-{formatBRL(row.cardFees)}</span>
                                    </div>
                                    <div className="flex justify-between pt-1 border-t border-slate-200 font-bold">
                                      <span>Lucro Líquido OS:</span>
                                      <span className={row.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                        {formatBRL(row.netProfit)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between text-slate-600">
                                      <span>Pago / Saldo:</span>
                                      <span>
                                        {formatBRL(row.totalPaid)} / {formatBRL(row.remainingBalance)}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SEÇÃO 3: GARANTIAS */}
      {section === 'warranties' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
          {summary.orders.filter(o => !o.isCancelled && !o.isBudget).length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              <ShieldCheck className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              Nenhuma garantia registrada para o filtro atual.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="dense-table text-left text-xs">
                <thead>
                  <tr>
                    <th>OS Nº</th>
                    {selectedClientId === 'all' && <th>Cliente</th>}
                    <th>Equipamento / S/N</th>
                    <th>Política de Garantia</th>
                    <th className="text-center">Início / Entrega</th>
                    <th className="text-center">Prazo</th>
                    <th className="text-center">Validade</th>
                    <th className="text-center">Situação</th>
                    <th className="text-right">Termo PDF</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.orders
                    .filter(o => !o.isCancelled && !o.isBudget)
                    .map(row => (
                      <tr key={row.order.id} className="dense-row">
                        <td className="font-mono font-bold text-slate-900">OS {row.order.code}</td>
                        {selectedClientId === 'all' && (
                          <td className="font-semibold text-slate-800">{row.order.clientName}</td>
                        )}
                        <td>
                          <div className="font-semibold text-slate-800">
                            {row.order.equipmentType || 'Equipamento atendido'}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {[row.order.equipmentModel, row.order.equipmentSerial ? `S/N: ${row.order.equipmentSerial}` : '']
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </div>
                        </td>
                        <td className="text-slate-700">{row.warrantyPolicyName}</td>
                        <td className="text-center font-mono text-slate-700">
                          {formatDateBR(row.completionDate || row.openDate)}
                        </td>
                        <td className="text-center font-mono font-bold text-slate-800">
                          {row.warrantyDays} dias
                        </td>
                        <td className="text-center font-mono text-slate-700">
                          {row.warrantyExpiresAt ? formatDateBR(row.warrantyExpiresAt) : 'Após entrega'}
                        </td>
                        <td className="text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${warrantyBadge(
                              row.warrantyStatus
                            )}`}
                          >
                            {warrantyLabel(row.warrantyStatus, row.warrantyDaysRemaining)}
                          </span>
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void downloadServiceOrderPdf({
                                os: row.order,
                                company: companySettings,
                                technicianName: row.technicianName,
                                paidFromReceipts: getPaidAmountForSource('os', row.order.id),
                                warrantyPolicies,
                                includeWarranty: true
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-[11px] font-bold cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            <span>OS + Garantia</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SEÇÃO 4: PERDAS, CUSTOS GERAIS, IMPOSTOS & TAXAS */}
      {section === 'costs_losses' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-rose-200 p-4 space-y-2 shadow-2xs">
              <div className="font-bold text-xs text-rose-800 uppercase flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> Detalhamento de Perdas
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Descontos Concedidos (OS + Vendas):</span>
                  <span className="font-mono font-bold text-rose-700">{formatBRL(summary.totalDiscountLosses)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">OS / Vendas Canceladas:</span>
                  <span className="font-mono font-bold text-rose-700">{formatBRL(summary.totalCancelledLosses)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Operações com Margem Negativa:</span>
                  <span className="font-mono font-bold text-rose-700">{formatBRL(summary.totalOperatingLosses)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Inadimplência (Parcelas Vencidas):</span>
                  <span className="font-mono font-bold text-amber-800">{formatBRL(summary.totalOverdueAmount)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-rose-100 font-black text-rose-900">
                  <span>Total de Perdas Contabilizadas:</span>
                  <span className="font-mono">{formatBRL(summary.totalLosses)}</span>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-amber-200 p-4 space-y-2 shadow-2xs">
              <div className="font-bold text-xs text-amber-900 uppercase flex items-center gap-1.5">
                <Wrench className="w-4 h-4" /> Custos Gerais Alocados
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Custo de Peças / Mercadorias (CMV):</span>
                  <span className="font-mono font-bold text-amber-800">{formatBRL(summary.totalPartsCost)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Mão de Obra Técnica Estimada (Horas):</span>
                  <span className="font-mono font-bold text-amber-800">{formatBRL(summary.totalLaborCost)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-amber-100 font-black text-amber-950">
                  <span>Total de Custos Gerais:</span>
                  <span className="font-mono">{formatBRL(summary.totalGeneralCosts)}</span>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-indigo-200 p-4 space-y-2 shadow-2xs">
              <div className="font-bold text-xs text-indigo-900 uppercase flex items-center gap-1.5">
                <Landmark className="w-4 h-4" /> Impostos & Custos de Taxas
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Impostos s/ Serviços (Anexo III ~6%):</span>
                  <span className="font-mono font-bold text-indigo-800">{formatBRL(summary.totalTaxServices)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Impostos s/ Peças/Vendas (Anexo I ~4%):</span>
                  <span className="font-mono font-bold text-indigo-800">{formatBRL(summary.totalTaxGoods)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Taxas de Cartão / Maquininha Absorvidas:</span>
                  <span className="font-mono font-bold text-indigo-800">{formatBRL(summary.totalCardFees)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-indigo-100 font-black text-indigo-950">
                  <span>Total Impostos + Taxas:</span>
                  <span className="font-mono">{formatBRL(summary.totalTaxes + summary.totalCardFees)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Tabela de Taxas de Cartão / Operadoras */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800 uppercase tracking-wider">
              Detalhamento de Taxas de Meios de Pagamento
            </div>
            {summary.installments.filter(i => i.feeAmount > 0).length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Nenhuma taxa de cartão ou operadora registrada nas transações deste filtro.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="dense-table text-left text-xs">
                  <thead>
                    <tr>
                      <th>Documento</th>
                      <th>Forma / Bandeira</th>
                      <th className="text-center">Alíquota</th>
                      <th className="text-center">Modo</th>
                      <th className="text-right">Valor Bruto</th>
                      <th className="text-right">Taxa Retida</th>
                      <th className="text-right">Valor Líquido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.installments
                      .filter(i => i.feeAmount > 0)
                      .map(inst => (
                        <tr key={inst.id} className="dense-row">
                          <td className="font-semibold text-slate-900">{inst.label}</td>
                          <td>
                            {inst.methodLabel}
                            {inst.cardBrand ? ` · ${inst.cardBrand.toUpperCase()}` : ''}
                            {inst.installments && inst.installments > 1 ? ` (${inst.installments}x)` : ''}
                          </td>
                          <td className="text-center font-mono">{inst.feeRatePercent.toFixed(2)}%</td>
                          <td className="text-center">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                inst.absorptionMode === 'assumir'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {inst.absorptionMode === 'assumir' ? 'Empresa Assume' : 'Repassada'}
                            </span>
                          </td>
                          <td className="text-right font-mono">{formatBRL(inst.grossAmount)}</td>
                          <td className="text-right font-mono font-bold text-rose-700">
                            -{formatBRL(inst.feeAmount)}
                          </td>
                          <td className="text-right font-mono font-semibold text-emerald-700">
                            {formatBRL(inst.netAmount)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SEÇÃO 5: FINANCEIRO COMPLETO (PARCELAS, VENDAS & RECIBOS) */}
      {section === 'financial' && (
        <div className="space-y-4">
          {/* Lançamentos e Parcelas */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#53383e]" />
                Lançamentos Financeiros, Parcelas & Vencimentos ({summary.installments.length})
              </span>
              <span className="text-xs font-mono font-bold text-slate-700">
                Recebido: <span className="text-emerald-700">{formatBRL(summary.totalPaid)}</span> · Pendente:{' '}
                <span className="text-rose-700">{formatBRL(summary.totalPendingBalance)}</span>
              </span>
            </div>

            {summary.installments.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Nenhum lançamento financeiro registrado para o filtro atual.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="dense-table text-left text-xs">
                  <thead>
                    <tr>
                      <th>Origem / Parcela</th>
                      {selectedClientId === 'all' && <th>Cliente</th>}
                      <th>Forma de Pagamento</th>
                      <th className="text-center">Vencimento</th>
                      <th className="text-center">Pagamento</th>
                      <th className="text-center">Status</th>
                      <th className="text-right">Bruto</th>
                      <th className="text-right">Taxa</th>
                      <th className="text-right">Líquido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.installments.map(inst => (
                      <tr key={inst.id} className="dense-row">
                        <td className="font-semibold text-slate-900">{inst.label}</td>
                        {selectedClientId === 'all' && (
                          <td className="text-slate-700">{inst.clientName}</td>
                        )}
                        <td>
                          {inst.methodLabel}
                          {inst.cardBrand ? ` · ${inst.cardBrand.toUpperCase()}` : ''}
                          {inst.installments && inst.installments > 1 ? ` ${inst.installments}x` : ''}
                        </td>
                        <td className="text-center font-mono text-slate-700">
                          {inst.dueDate ? formatDateBR(inst.dueDate) : '—'}
                        </td>
                        <td className="text-center font-mono text-slate-700">
                          {inst.paidAt ? formatDateBR(inst.paidAt) : '—'}
                        </td>
                        <td className="text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              inst.status === 'pago'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : inst.status === 'vencido'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {inst.status === 'pago'
                              ? 'Pago'
                              : inst.status === 'vencido'
                              ? 'Vencido'
                              : 'Pendente'}
                          </span>
                        </td>
                        <td className="text-right font-mono font-semibold">{formatBRL(inst.grossAmount)}</td>
                        <td className="text-right font-mono text-rose-700">
                          {inst.feeAmount > 0 ? `-${formatBRL(inst.feeAmount)}` : '—'}
                        </td>
                        <td className="text-right font-mono font-bold text-slate-900">
                          {formatBRL(inst.netAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Vendas Diretas do Cliente */}
          {summary.sales.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5 text-[#53383e]" />
                Vendas Diretas ({summary.sales.length})
              </div>
              <div className="overflow-x-auto">
                <table className="dense-table text-left text-xs">
                  <thead>
                    <tr>
                      <th>Venda Nº</th>
                      <th>Data</th>
                      <th className="text-right">Receita Líq.</th>
                      <th className="text-right">Custo CMV</th>
                      <th className="text-right">Impostos + Taxas</th>
                      <th className="text-right">Lucro Líq.</th>
                      <th className="text-right">Pago / Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.sales.map(s => (
                      <tr key={s.sale.id} className="dense-row">
                        <td className="font-mono font-bold text-slate-900">
                          {s.sale.code}
                          {s.isCancelled && (
                            <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                              CANCELADA
                            </span>
                          )}
                        </td>
                        <td className="font-mono">{formatDateBR(s.date)}</td>
                        <td className="text-right font-mono font-semibold">{formatBRL(s.netTotal)}</td>
                        <td className="text-right font-mono text-amber-800">{formatBRL(s.partsCost)}</td>
                        <td className="text-right font-mono text-indigo-700">
                          {formatBRL(s.estimatedTaxes + s.cardFees)}
                        </td>
                        <td
                          className={`text-right font-mono font-bold ${
                            s.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatBRL(s.netProfit)}
                        </td>
                        <td className="text-right font-mono">
                          {formatBRL(s.totalPaid)} /{' '}
                          <span className={s.remainingBalance > 0.01 ? 'text-rose-700 font-bold' : 'text-emerald-700'}>
                            {formatBRL(s.remainingBalance)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Recibos Emitidos */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-[#53383e]" />
              Recibos Emitidos ({summary.receipts.length})
            </div>
            {summary.receipts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Nenhum recibo emitido para este cliente no período selecionado.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="dense-table text-left text-xs">
                  <thead>
                    <tr>
                      <th>Recibo Nº</th>
                      <th>Origem</th>
                      <th>Data Emissão</th>
                      <th className="text-right">Valor Pago</th>
                      <th className="text-right">Download PDF</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.receipts.map(rec => (
                      <tr key={rec.id} className="dense-row">
                        <td className="font-mono font-bold text-slate-900">{rec.receiptNumber}</td>
                        <td>
                          {rec.sourceType === 'os' ? 'OS' : 'Venda'} {rec.sourceCode}
                        </td>
                        <td className="font-mono">{formatDateBR(rec.createdAt.slice(0, 10))}</td>
                        <td className="text-right font-mono font-bold text-emerald-700">
                          {formatBRL(rec.amountPaidNow)}
                        </td>
                        <td className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => downloadReceiptPdf(rec, companySettings, 'a4')}
                              className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold cursor-pointer"
                            >
                              PDF A4
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadReceiptPdf(rec, companySettings, 'thermal')}
                              className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold cursor-pointer"
                            >
                              80mm
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
