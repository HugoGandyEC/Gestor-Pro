import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Package,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Square,
  Trash2,
  Wrench,
  X
} from 'lucide-react';
import {
  Client,
  CompanySettings,
  Product,
  ServiceMaterialTemplateItem,
  ServiceOrderClientMaterialList
} from '../../types';
import { formatBRL } from '../../context/AppContext';
import { LiveSearchInput, LiveSearchOption } from '../../components/LiveSearchInput';
import {
  buildClientMaterialListWhatsAppText,
  downloadClientMaterialListPdf
} from '../../utils/documentPdfGenerators';

export interface SelectedChecklistMaterial {
  id: string;
  productId?: string;
  name: string;
  code?: string;
  unit: string;
  quantity: number;
  cost: number;
  unitPrice: number;
  currentStock: number;
  notes: string;
  selected: boolean;
}

interface ServiceMaterialsChecklistModalProps {
  serviceId?: string;
  serviceName: string;
  initialTemplateItems: ServiceMaterialTemplateItem[];
  products: Product[];
  client?: Client;
  osCode?: string;
  companySettings: CompanySettings;
  onAddToOS: (items: SelectedChecklistMaterial[]) => void;
  onCreateDirectSale: (items: SelectedChecklistMaterial[]) => { saleCode: string; total: number } | null;
  onSaveClientList: (list: ServiceOrderClientMaterialList) => void;
  onClose: () => void;
}

export const ServiceMaterialsChecklistModal: React.FC<ServiceMaterialsChecklistModalProps> = ({
  serviceId,
  serviceName,
  initialTemplateItems,
  products,
  client,
  osCode,
  companySettings,
  onAddToOS,
  onCreateDirectSale,
  onSaveClientList,
  onClose
}) => {
  const isWholesale = client?.customerType === 'atacado';

  const buildInitialRows = (): SelectedChecklistMaterial[] =>
    initialTemplateItems.map((tpl, idx) => {
      const prod = products.find(p => p.id === tpl.productId);
      const unitPrice = prod
        ? isWholesale && Number(prod.wholesalePrice || 0) > 0
          ? Number(prod.wholesalePrice)
          : Number(prod.retailPrice || 0)
        : 0;
      return {
        id: `chk-mat-${tpl.id || idx}-${Date.now()}`,
        productId: prod?.id || tpl.productId,
        name: prod?.name || tpl.productName,
        code: prod?.code,
        unit: prod?.unit || tpl.unit || 'UN',
        quantity: Math.max(0.1, Number(tpl.quantity || 1)),
        cost: Number(prod?.costPrice || 0),
        unitPrice,
        currentStock: prod ? Number(prod.currentStock || 0) : 0,
        notes: tpl.notes || '',
        selected: true
      };
    });

  const [rows, setRows] = useState<SelectedChecklistMaterial[]>(buildInitialRows);
  const [showAddExtra, setShowAddExtra] = useState(false);
  const [extraSearch, setExtraSearch] = useState('');

  // Inline confirmation when internal action has low/zero stock items
  const [pendingStockConfirm, setPendingStockConfirm] = useState<'os' | 'sale' | null>(null);

  // Client external purchase list step
  const [generatedClientList, setGeneratedClientList] = useState<ServiceOrderClientMaterialList | null>(null);
  const [hidePrices, setHidePrices] = useState(true);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [savedClientListId, setSavedClientListId] = useState<string | null>(null);

  const selectedRows = useMemo(
    () => rows.filter(r => r.selected && Number(r.quantity) > 0),
    [rows]
  );

  const allSelected = rows.length > 0 && rows.every(r => r.selected);

  const selectedTotal = useMemo(
    () => selectedRows.reduce((sum, r) => sum + Number(r.quantity || 0) * Number(r.unitPrice || 0), 0),
    [selectedRows]
  );

  const insufficientStockItems = useMemo(
    () =>
      selectedRows.filter(r => {
        if (!r.productId) return false;
        const prod = products.find(p => p.id === r.productId);
        const liveStock = prod ? Number(prod.currentStock || 0) : r.currentStock;
        return liveStock <= 0 || Number(r.quantity || 0) > liveStock;
      }),
    [selectedRows, products]
  );

  const toggleAll = () => {
    const next = !allSelected;
    setRows(prev => prev.map(r => ({ ...r, selected: next })));
    setPendingStockConfirm(null);
  };

  const toggleRow = (id: string) => {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, selected: !r.selected } : r)));
    setPendingStockConfirm(null);
  };

  const updateRow = (id: string, patch: Partial<SelectedChecklistMaterial>) => {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)));
    setPendingStockConfirm(null);
  };

  const removeRow = (id: string) => {
    setRows(prev => prev.filter(r => r.id !== id));
    setPendingStockConfirm(null);
  };

  const handleAddExtraProduct = (productId: string) => {
    const prod = products.find(p => p.id === productId);
    if (!prod) return;

    const existing = rows.find(r => r.productId === prod.id);
    if (existing) {
      setRows(prev =>
        prev.map(r =>
          r.id === existing.id
            ? { ...r, selected: true, quantity: Number(r.quantity || 0) + 1 }
            : r
        )
      );
    } else {
      const unitPrice =
        isWholesale && Number(prod.wholesalePrice || 0) > 0
          ? Number(prod.wholesalePrice)
          : Number(prod.retailPrice || 0);
      setRows(prev => [
        ...prev,
        {
          id: `chk-extra-${prod.id}-${Date.now()}`,
          productId: prod.id,
          name: prod.name,
          code: prod.code,
          unit: prod.unit || 'UN',
          quantity: 1,
          cost: Number(prod.costPrice || 0),
          unitPrice,
          currentStock: Number(prod.currentStock || 0),
          notes: '',
          selected: true
        }
      ]);
    }
    setExtraSearch('');
    setShowAddExtra(false);
    setPendingStockConfirm(null);
  };

  const allowNegativeStock = Boolean(companySettings.allowNegativeStock);

  const handleActionAddToOS = (force = false) => {
    if (selectedRows.length === 0) return;
    if (!force && !allowNegativeStock && insufficientStockItems.length > 0) {
      setPendingStockConfirm('os');
      return;
    }
    onAddToOS(selectedRows);
    onClose();
  };

  const handleActionDirectSale = (force = false) => {
    if (selectedRows.length === 0) return;
    if (!force && !allowNegativeStock && insufficientStockItems.length > 0) {
      setPendingStockConfirm('sale');
      return;
    }
    const result = onCreateDirectSale(selectedRows);
    if (result) {
      onClose();
    }
  };

  // Never checks or warns about stock!
  const handleOpenClientListMode = () => {
    if (selectedRows.length === 0) return;
    const listId = savedClientListId || `cml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const list: ServiceOrderClientMaterialList = {
      id: listId,
      serviceId,
      serviceName,
      createdAt: new Date().toISOString().split('T')[0],
      hidePrices,
      items: selectedRows.map(r => ({
        id: r.id,
        productId: r.productId,
        name: r.name,
        unit: r.unit || 'UN',
        quantity: Number(r.quantity || 1),
        unitPrice: Number(r.unitPrice || 0),
        notes: r.notes.trim() || undefined
      }))
    };
    setGeneratedClientList(list);
    setSavedClientListId(listId);
    setPendingStockConfirm(null);
    onSaveClientList(list);
  };

  const handleToggleHidePrices = (nextHide: boolean) => {
    setHidePrices(nextHide);
    if (generatedClientList) {
      const updated = { ...generatedClientList, hidePrices: nextHide };
      setGeneratedClientList(updated);
      onSaveClientList(updated);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!generatedClientList) return;
    const text = buildClientMaterialListWhatsAppText({
      company: companySettings,
      list: generatedClientList,
      osCode,
      clientName: client?.name,
      hidePrices
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2600);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2600);
    }
  };

  const handleDownloadClientPdf = async () => {
    if (!generatedClientList) return;
    setIsDownloadingPdf(true);
    try {
      const formattedAddress = client
        ? [
            [client.street, client.number].filter(Boolean).join(', '),
            client.neighborhood,
            client.city ? `${client.city}/${client.state || ''}` : ''
          ]
            .filter(Boolean)
            .join(' - ')
        : undefined;

      await downloadClientMaterialListPdf({
        company: companySettings,
        list: generatedClientList,
        osCode,
        clientName: client?.name,
        clientDocument: client?.document,
        clientPhone: client?.phone,
        clientAddress: formattedAddress,
        hidePrices
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const whatsAppPreview = useMemo(() => {
    if (!generatedClientList) return '';
    return buildClientMaterialListWhatsAppText({
      company: companySettings,
      list: generatedClientList,
      osCode,
      clientName: client?.name,
      hidePrices
    });
  }, [companySettings, generatedClientList, osCode, client?.name, hidePrices]);

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#53383e] text-white flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/75">
              <Package className="w-3.5 h-3.5" />
              <span>Checklist Inteligente de Materiais</span>
              {osCode && (
                <span className="px-1.5 py-0.5 rounded bg-white/15 text-white font-mono">
                  {osCode}
                </span>
              )}
            </div>
            <h3 className="text-base sm:text-lg font-bold leading-snug mt-0.5 truncate">
              Materiais Sugeridos para {serviceName}
            </h3>
            {client && (
              <p className="text-xs text-white/80 mt-0.5 truncate">
                Cliente: <span className="font-semibold text-white">{client.name}</span>
                {isWholesale && ' · Tabela Atacado aplicada'}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* BODY */}
        {generatedClientList ? (
          /* ETAPA: LISTA DE MATERIAIS PARA O CLIENTE (COMPRA EXTERNA) */
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Check className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-emerald-900">
                    Lista para o Cliente registrada nesta Ordem de Serviço!
                  </p>
                  <p className="text-[11px] text-emerald-700 mt-0.5">
                    Nenhuma baixa de estoque foi feita e nenhum valor foi somado à OS ou Venda. Você pode reenviar ou imprimir a qualquer momento na aba da OS.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGeneratedClientList(null)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer shrink-0"
              >
                Voltar e editar itens
              </button>
            </div>

            {/* Opção de ocultar preços unitários */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hidePrices}
                  onChange={(e) => handleToggleHidePrices(e.target.checked)}
                  className="w-4 h-4 accent-[#53383e] rounded cursor-pointer"
                />
                <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  {hidePrices ? <EyeOff className="w-3.5 h-3.5 text-[#53383e]" /> : <Eye className="w-3.5 h-3.5 text-slate-500" />}
                  Ocultar preços unitários no PDF e no texto (ideal para o cliente comprar fora)
                </span>
              </label>
              <span className="text-[11px] text-slate-500 font-medium">
                {generatedClientList.items.length}{' '}
                {generatedClientList.items.length === 1 ? 'material listado' : 'materiais listados'}
              </span>
            </div>

            {/* Prévia dos itens */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-600 uppercase text-[10px]">
                    <tr>
                      <th className="px-3 py-2">Material / Especificação Técnica</th>
                      <th className="px-3 py-2 text-center w-20">Unid.</th>
                      <th className="px-3 py-2 text-center w-20">Qtd.</th>
                      {!hidePrices && <th className="px-3 py-2 text-right w-28">Ref. Unit.</th>}
                      {!hidePrices && <th className="px-3 py-2 text-right w-28">Subtotal</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {generatedClientList.items.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-slate-900">{item.name}</p>
                          {item.notes && (
                            <p className="text-[11px] text-slate-500 mt-0.5">Especificação: {item.notes}</p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center font-mono text-slate-600">{item.unit}</td>
                        <td className="px-3 py-2 text-center font-mono font-bold text-slate-900">{item.quantity}</td>
                        {!hidePrices && (
                          <td className="px-3 py-2 text-right font-mono text-slate-600">
                            {formatBRL(item.unitPrice)}
                          </td>
                        )}
                        {!hidePrices && (
                          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                            {formatBRL(item.quantity * item.unitPrice)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Prévia do texto WhatsApp */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Prévia da mensagem para WhatsApp
                </span>
                <button
                  type="button"
                  onClick={handleCopyWhatsApp}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                >
                  {copiedWhatsApp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedWhatsApp ? 'Texto copiado!' : 'Copiar para WhatsApp'}
                </button>
              </div>
              <pre className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-700 whitespace-pre-wrap font-sans max-h-40 overflow-y-auto">
                {whatsAppPreview}
              </pre>
            </div>
          </div>
        ) : (
          /* ETAPA PRINCIPAL: SELEÇÃO E DESTINO DOS MATERIAIS */
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Barra superior de controle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={toggleAll}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                >
                  {allSelected ? (
                    <CheckSquare className="w-3.5 h-3.5 text-[#53383e]" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  {allSelected ? 'Desmarcar todos' : 'Marcar todos'}
                </button>
                <span className="text-xs text-slate-600">
                  <strong className="text-slate-900">{selectedRows.length}</strong> de {rows.length} selecionado(s) · Total:{' '}
                  <strong className="font-mono text-[#53383e]">{formatBRL(selectedTotal)}</strong>
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowAddExtra(prev => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar outro material do estoque
              </button>
            </div>

            {/* Picker rápido para incluir item extra */}
            {showAddExtra && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Incluir material extra do estoque
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddExtra(false)}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <LiveSearchInput<Product>
                  placeholder="Digite o nome, código ou categoria do produto..."
                  value={extraSearch}
                  minChars={1}
                  maxResults={15}
                  clearOnSelect
                  onChange={setExtraSearch}
                  getOptions={(query): LiveSearchOption<Product>[] => {
                    const q = query.trim().toLowerCase();
                    return products
                      .filter(
                        p =>
                          p.name.toLowerCase().includes(q) ||
                          (p.code || '').toLowerCase().includes(q) ||
                          (p.sku || '').toLowerCase().includes(q) ||
                          (p.category || '').toLowerCase().includes(q)
                      )
                      .map((p) => ({
                        id: p.id,
                        title: p.name,
                        subtitle: `${p.code || p.sku || 'S/C'} · Saldo: ${p.currentStock} ${p.unit || 'UN'}`,
                        priceText: formatBRL(
                          isWholesale && p.wholesalePrice > 0 ? p.wholesalePrice : p.retailPrice
                        ),
                        data: p
                      }));
                  }}
                  onSelect={(opt) => handleAddExtraProduct(opt.id)}
                  emptyLabel="Nenhum produto encontrado no estoque."
                />
              </div>
            )}

            {/* Tabela / Lista responsiva dos materiais */}
            {rows.length === 0 ? (
              <div className="text-center py-10 border border-dashed border-slate-200 rounded-xl text-xs text-slate-400">
                Nenhum material na lista. Clique em &quot;+ Adicionar outro material do estoque&quot; para incluir itens.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2.5 w-10 text-center">Sel.</th>
                        <th className="px-3 py-2.5">Produto / Especificação Técnica</th>
                        <th className="px-3 py-2.5 text-center w-24">Estoque</th>
                        <th className="px-3 py-2.5 text-center w-24">Qtd.</th>
                        <th className="px-3 py-2.5 text-right w-28">Valor Unit.</th>
                        <th className="px-3 py-2.5 text-right w-28">Subtotal</th>
                        <th className="px-2 py-2.5 w-9"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map((row) => {
                        const prod = row.productId ? products.find(p => p.id === row.productId) : undefined;
                        const liveStock = prod ? Number(prod.currentStock || 0) : row.currentStock;
                        const isLowForInternal = row.selected && (liveStock <= 0 || Number(row.quantity || 0) > liveStock);
                        const lineTotal = Number(row.quantity || 0) * Number(row.unitPrice || 0);

                        return (
                          <tr
                            key={row.id}
                            className={`${row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-65'} transition-colors`}
                          >
                            <td className="px-3 py-2.5 text-center align-top pt-3">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={() => toggleRow(row.id)}
                                className="w-4 h-4 accent-[#53383e] rounded cursor-pointer"
                              />
                            </td>
                            <td className="px-3 py-2.5 align-top">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-slate-900">{row.name}</span>
                                {row.code && (
                                  <span className="text-[10px] font-mono text-slate-400">{row.code}</span>
                                )}
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                  {row.unit}
                                </span>
                              </div>
                              <input
                                type="text"
                                value={row.notes}
                                onChange={(e) => updateRow(row.id, { notes: e.target.value })}
                                placeholder="Observação / especificação técnica (ex: bitola, marca, voltagem)..."
                                className="mt-1.5 w-full px-2.5 py-1 border border-slate-200 rounded-md text-[11px] text-slate-700 bg-slate-50/60 focus:bg-white focus:outline-none focus:border-[#53383e]"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-center align-top pt-3">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                                  isLowForInternal
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                                title={
                                  isLowForInternal
                                    ? 'Saldo insuficiente para baixa interna (OS/Venda). Não impede Lista para o Cliente.'
                                    : 'Saldo atual em estoque'
                                }
                              >
                                {liveStock} {row.unit}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-center align-top pt-2.5">
                              <input
                                type="number"
                                min={0.1}
                                step="any"
                                value={row.quantity}
                                onChange={(e) =>
                                  updateRow(row.id, {
                                    quantity: Math.max(0.1, parseFloat(e.target.value) || 0.1)
                                  })
                                }
                                className="w-20 px-2 py-1 border border-slate-200 rounded-md text-xs font-mono text-center font-semibold focus:outline-none focus:border-[#53383e]"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-right align-top pt-2.5">
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={row.unitPrice}
                                onChange={(e) =>
                                  updateRow(row.id, {
                                    unitPrice: Math.max(0, parseFloat(e.target.value) || 0)
                                  })
                                }
                                className="w-24 px-2 py-1 border border-slate-200 rounded-md text-xs font-mono text-right focus:outline-none focus:border-[#53383e]"
                              />
                            </td>
                            <td className="px-3 py-2.5 text-right align-top pt-3 font-mono font-bold text-slate-900 tabular-nums">
                              {formatBRL(lineTotal)}
                            </td>
                            <td className="px-2 py-2.5 text-center align-top pt-2.5">
                              <button
                                type="button"
                                onClick={() => removeRow(row.id)}
                                className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                title="Remover da sugestão"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Alerta visual de estoque APENAS para OS / Venda Avulsa */}
            {insufficientStockItems.length > 0 && (
              <div
                className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  pendingStockConfirm
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      pendingStockConfirm ? 'text-rose-600' : 'text-amber-600'
                    }`}
                  />
                  <div>
                    <p className="font-bold">
                      {pendingStockConfirm
                        ? `Confirmação de estoque para ${
                            pendingStockConfirm === 'os' ? 'Lançar na OS' : 'Gerar Venda Avulsa'
                          }`
                        : `Atenção ao estoque (apenas para Lançar na OS ou Gerar Venda Avulsa)`}
                    </p>
                    <p className="text-[11px] mt-0.5 opacity-90">
                      {insufficientStockItems
                        .map(item => {
                          const p = products.find(pr => pr.id === item.productId);
                          const st = p ? p.currentStock : item.currentStock;
                          return `${item.name} (saldo: ${st}, solicitado: ${item.quantity})`;
                        })
                        .join(' · ')}
                    </p>
                    <p className="text-[11px] mt-1 opacity-80">
                      {allowNegativeStock
                        ? 'Estoque negativo permitido nas Configurações — você pode lançar normalmente. '
                        : ''}
                      Se optar por <strong>Gerar Lista para o Cliente (Compra Externa)</strong>, o estoque não é utilizado nem bloqueado.
                    </p>
                  </div>
                </div>
                {pendingStockConfirm && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPendingStockConfirm(null)}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-rose-700 text-[11px] font-semibold hover:bg-rose-50 cursor-pointer"
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        pendingStockConfirm === 'os'
                          ? handleActionAddToOS(true)
                          : handleActionDirectSale(true)
                      }
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Confirmar mesmo assim
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* FOOTER ACTIONS */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 shrink-0">
          {generatedClientList ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyWhatsApp}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                >
                  {copiedWhatsApp ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedWhatsApp ? 'Copiado para WhatsApp!' : 'Copiar Texto (WhatsApp)'}
                </button>
                <button
                  type="button"
                  disabled={isDownloadingPdf}
                  onClick={handleDownloadClientPdf}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#53383e] hover:bg-[#3f292e] text-white transition-colors cursor-pointer disabled:opacity-60"
                >
                  <FileText className="w-4 h-4" />
                  {isDownloadingPdf ? 'Gerando PDF...' : 'Gerar / Imprimir PDF Limpo'}
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors cursor-pointer"
              >
                Concluir e Voltar à OS
              </button>
            </div>
          ) : (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer order-last lg:order-first"
              >
                Ignorar / Apenas Serviço
              </button>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={selectedRows.length === 0}
                  onClick={handleOpenClientListMode}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#53383e]/30 bg-white hover:bg-[#53383e]/5 text-[#53383e] text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  Gerar Lista para o Cliente (Compra Externa)
                </button>

                <button
                  type="button"
                  disabled={selectedRows.length === 0}
                  onClick={() => handleActionDirectSale(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  Gerar Venda Avulsa
                </button>

                <button
                  type="button"
                  disabled={selectedRows.length === 0}
                  onClick={() => handleActionAddToOS(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#53383e] hover:bg-[#3f292e] text-white text-xs font-bold shadow-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Lançar na OS
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
