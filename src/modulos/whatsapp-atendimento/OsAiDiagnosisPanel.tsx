import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  FileSearch,
  Loader2,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  Wrench
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { aiApi } from '../../services/api';
import { sendWhatsAppMessage } from '../../services/whatsappService';
import type { OsAiDiagnosisResult } from '../../types';

const SEVERITY_LABEL: Record<OsAiDiagnosisResult['severity'], { label: string; tone: string }> = {
  baixa: { label: 'Severidade baixa', tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  media: { label: 'Severidade média', tone: 'text-amber-800 bg-amber-50 border-amber-200' },
  alta: { label: 'Severidade alta', tone: 'text-orange-800 bg-orange-50 border-orange-200' },
  critica: { label: 'Severidade crítica', tone: 'text-rose-800 bg-rose-50 border-rose-200' }
};

export const OsAiDiagnosisPanel: React.FC = () => {
  const { serviceOrders, clients, companySettings, aiAssistantConfig } = useApp();

  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [equipment, setEquipment] = useState<string>('');
  const [brandModel, setBrandModel] = useState<string>('');
  const [reportedIssue, setReportedIssue] = useState<string>('');
  const [technicalNotes, setTechnicalNotes] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [orderCode, setOrderCode] = useState<string>('');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<OsAiDiagnosisResult | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const sortedOrders = useMemo(
    () =>
      [...serviceOrders].sort((a, b) =>
        String(b.openDate || '').localeCompare(String(a.openDate || ''))
      ),
    [serviceOrders]
  );

  const handleSelectOrder = (id: string) => {
    setSelectedOrderId(id);
    setErrorMsg(null);
    if (!id) {
      setOrderCode('');
      setCustomerName('');
      setCustomerPhone('');
      return;
    }
    const order = serviceOrders.find((o) => o.id === id);
    if (!order) return;
    const client = clients.find((c) => c.id === order.clientId);
    setOrderCode(order.code || order.id);
    setCustomerName(order.clientName || client?.name || '');
    setCustomerPhone(order.clientPhone || client?.phone || '');
    setEquipment(order.equipmentType || order.description || '');
    setBrandModel(
      [order.equipmentModel, order.equipmentSerial ? `SN: ${order.equipmentSerial}` : '']
        .filter(Boolean)
        .join(' · ')
    );
    setReportedIssue(order.description || '');
    setTechnicalNotes(
      order.services && order.services.length > 0
        ? `Serviços listados na O.S.: ${order.services.map((s) => s.name).join(', ')}`
        : ''
    );
  };

  const handleGenerateDiagnosis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!equipment.trim() || !reportedIssue.trim()) {
      setErrorMsg('Informe o equipamento/serviço e o defeito relatado para gerar o diagnóstico.');
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const diagnosis = await aiApi.osDiagnosis({
        orderCode: orderCode || undefined,
        clientName: customerName || undefined,
        equipment: equipment.trim(),
        brandModel: brandModel.trim() || undefined,
        reportedIssue: reportedIssue.trim(),
        technicalNotes: technicalNotes.trim() || undefined,
        companyName: companySettings.tradeName || companySettings.companyName,
        companyInstructions: [
          aiAssistantConfig.companyKnowledgeBase,
          aiAssistantConfig.osDiagnosisGuidelines
        ]
          .filter(Boolean)
          .join('\n')
      });
      setResult(diagnosis);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar diagnóstico técnico com IA.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyWhatsAppMessage = async () => {
    if (!result?.customerWhatsAppMessage) return;
    try {
      await navigator.clipboard.writeText(result.customerWhatsAppMessage);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2500);
    } catch {}
  };

  const handleSendViaWhatsApp = () => {
    if (!result?.customerWhatsAppMessage) return;
    sendWhatsAppMessage(customerPhone || companySettings.phone || '', result.customerWhatsAppMessage);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Formulário de entrada */}
      <form
        onSubmit={handleGenerateDiagnosis}
        className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Pré-diagnóstico Técnico de O.S.
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Selecione uma Ordem de Serviço cadastrada ou informe o defeito manualmente para gerar causas prováveis, checklist e mensagem ao cliente.
          </p>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-700">
            Importar de uma Ordem de Serviço do ERP (opcional)
          </label>
          <select
            value={selectedOrderId}
            onChange={(e) => handleSelectOrder(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
          >
            <option value="">Preencher manualmente...</option>
            {sortedOrders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.code || o.id} · {o.clientName} ({o.equipmentType || o.description || 'O.S.'})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Equipamento / Serviço *
            </label>
            <input
              type="text"
              value={equipment}
              onChange={(e) => setEquipment(e.target.value)}
              placeholder="Ex.: Motobomba, Boiler Solar, Filtro..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
              required
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Marca / Modelo
            </label>
            <input
              type="text"
              value={brandModel}
              onChange={(e) => setBrandModel(e.target.value)}
              placeholder="Ex.: Sodramar 1/2 CV"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Cliente
            </label>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nome do cliente"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              WhatsApp do Cliente
            </label>
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="(11) 99999-9999"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-700">
            Defeito / Sintoma relatado *
          </label>
          <textarea
            rows={4}
            value={reportedIssue}
            onChange={(e) => setReportedIssue(e.target.value)}
            placeholder="Descreva barulhos, vazamentos, códigos de erro, desarme de disjuntor ou transcrição do áudio do cliente..."
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e] resize-y"
            required
          />
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-slate-700">
            Observações do técnico (opcional)
          </label>
          <textarea
            rows={2}
            value={technicalNotes}
            onChange={(e) => setTechnicalNotes(e.target.value)}
            placeholder="Medições elétricas, histórico de manutenção anterior ou peças já trocadas..."
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e] resize-y"
          />
        </div>

        {errorMsg && (
          <div className="p-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={isLoading || !aiAssistantConfig.enableOsDiagnosis}
          className="w-full py-2.5 px-4 bg-[#53383e] hover:bg-[#3f292e] disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Gerando diagnóstico técnico...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Gerar Diagnóstico com IA
            </>
          )}
        </button>
      </form>

      {/* Resultado do diagnóstico */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
        {!result ? (
          <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center px-6 py-10">
            <FileSearch className="w-10 h-10 text-slate-300 mb-3" />
            <h3 className="text-sm font-semibold text-slate-800">
              Nenhum diagnóstico gerado ainda
            </h3>
            <p className="text-xs text-slate-500 max-w-md mt-1">
              Selecione uma O.S. ou informe o defeito relatado ao lado para receber causas prováveis, roteiro de testes em campo, peças sugeridas e resposta pronta para o cliente no WhatsApp.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div>
                <div className="text-xs text-slate-500">
                  {orderCode ? `Ordem ${orderCode} · ` : ''}
                  {equipment}
                  {brandModel ? ` · ${brandModel}` : ''}
                </div>
                <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                  Laudo de Pré-Análise Técnica
                </h3>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className={`px-2.5 py-1 rounded-md border font-medium ${SEVERITY_LABEL[result.severity].tone}`}>
                  {SEVERITY_LABEL[result.severity].label}
                </span>
                <span className="inline-flex items-center gap-1 text-slate-600 tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  ~{result.estimatedMinutes} min
                </span>
              </div>
            </div>

            <p className="text-sm text-slate-700 leading-relaxed">{result.summary}</p>

            {result.safetyWarnings.length > 0 && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                  <ShieldAlert className="w-4 h-4" />
                  Alertas de Segurança em Campo
                </div>
                <ul className="space-y-1 text-xs text-amber-900 list-disc pl-4">
                  {result.safetyWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
                  Causas Prováveis
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {result.probableCauses.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>

              <div className="p-4 rounded-lg border border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                  <Wrench className="w-3.5 h-3.5 text-slate-500" />
                  Peças / Insumos Sugeridos
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                  {result.recommendedParts.length > 0 ? (
                    result.recommendedParts.map((p, i) => <li key={i}>{p}</li>)
                  ) : (
                    <li className="text-slate-400">Avaliar após inspeção física.</li>
                  )}
                </ul>
              </div>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 space-y-2">
              <div className="text-xs font-semibold text-slate-800 uppercase tracking-wide">
                Roteiro de Verificação em Campo
              </div>
              <ol className="space-y-1.5 text-xs text-slate-700 list-decimal pl-4">
                {result.diagnosticChecklist.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>

            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  Mensagem pronta para o cliente (WhatsApp)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyWhatsAppMessage}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedMsg ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        Copiada
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleSendViaWhatsApp}
                    className="px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Abrir no WhatsApp
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-700 whitespace-pre-line leading-relaxed bg-white p-3 rounded-md border border-slate-200">
                {result.customerWhatsAppMessage}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
