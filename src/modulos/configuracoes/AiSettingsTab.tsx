import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  Save,
  Server,
  Sparkles,
  Webhook
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { aiApi, type AiEngineStatus } from '../../services/api';
import type { AiAssistantConfig, TextImprovementTone } from '../../types';

const TONE_LABELS: Array<{ id: TextImprovementTone; label: string }> = [
  { id: 'profissional', label: 'Profissional e claro' },
  { id: 'amigavel', label: 'Amigável e acolhedor' },
  { id: 'objetivo', label: 'Direto e objetivo' },
  { id: 'tecnico', label: 'Técnico consultivo' },
  { id: 'cobranca_educada', label: 'Cobrança cordial' }
];

export const AiSettingsTab: React.FC = () => {
  const { aiAssistantConfig, updateAiAssistantConfig, whatsappDeskState, updateWhatsAppDeskState, companySettings } =
    useApp();

  const [form, setForm] = useState<AiAssistantConfig>({ ...aiAssistantConfig });
  const [status, setStatus] = useState<AiEngineStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Teste rápido ao vivo
  const [testInput, setTestInput] = useState(
    'oi cliente sua bomba fico pronta pode vir buscar ou agendar entrega amanha de manha'
  );
  const [testOutput, setTestOutput] = useState('');
  const [testError, setTestError] = useState<string | null>(null);
  const [testingAi, setTestingAi] = useState(false);

  useEffect(() => {
    setForm({ ...aiAssistantConfig });
  }, [aiAssistantConfig]);

  const checkServerStatus = async () => {
    setCheckingStatus(true);
    try {
      const res = await aiApi.status();
      setStatus(res);
    } catch {
      setStatus(null);
    } finally {
      setCheckingStatus(false);
    }
  };

  useEffect(() => {
    void checkServerStatus();
  }, []);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/webhook`
      : '/api/whatsapp/webhook';

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateAiAssistantConfig(form);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3500);
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2500);
    } catch {}
  };

  const handleRunLiveTest = async () => {
    if (!testInput.trim()) return;
    setTestingAi(true);
    setTestError(null);
    setTestOutput('');
    try {
      const res = await aiApi.improveText({
        text: testInput.trim(),
        tone: form.defaultTone,
        companyName: companySettings.tradeName || companySettings.companyName,
        companyInstructions: form.companyKnowledgeBase
      });
      setTestOutput(res.improvedText);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Falha ao consultar o motor de IA Gemini.');
    } finally {
      setTestingAi(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Status do motor Gemini Server-Side */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[#53383e]" />
            <h3 className="text-sm font-semibold text-slate-900">
              Motor de Inteligência Artificial (Google Gemini no Servidor)
            </h3>
          </div>
          <p className="text-xs text-slate-600 max-w-2xl">
            Por segurança, a variável <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">GEMINI_API_KEY</code> permanece protegida exclusivamente no ambiente do servidor (<code className="font-mono bg-slate-100 px-1 py-0.5 rounded">.env</code> na VPS) e nunca é exibida ou armazenada no navegador.
          </p>
          {status && (
            <div className="text-xs text-slate-600 pt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Status:{' '}
                <strong className={status.configured ? 'text-emerald-700' : 'text-amber-700'}>
                  {status.configured ? 'Chave ativa no servidor' : 'Aguardando GEMINI_API_KEY no .env'}
                </strong>
              </span>
              <span>·</span>
              <span>
                Texto/O.S.: <code className="font-mono text-[11px]">{status.textModel}</code>
              </span>
              <span>·</span>
              <span>
                Transcrição de Áudio: <code className="font-mono text-[11px]">{status.audioModel}</code>
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void checkServerStatus()}
          disabled={checkingStatus}
          className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer self-start md:self-center"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
          Verificar Servidor
        </button>
      </div>

      {/* Formulário de preferências e instruções da IA */}
      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Comportamento do Assistente IA & Diagnóstico de O.S.
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Personalize o tom das respostas no WhatsApp, recursos habilitados e diretrizes técnicas da empresa.
            </p>
          </div>
          {savedNotice && (
            <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" />
              Salvo
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Nome do Assistente</label>
            <input
              type="text"
              value={form.assistantName}
              onChange={(e) => setForm((p) => ({ ...p, assistantName: e.target.value }))}
              placeholder="Ex.: Assistente FIRE"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">Tom de Voz Padrão</label>
            <select
              value={form.defaultTone}
              onChange={(e) => setForm((p) => ({ ...p, defaultTone: e.target.value as TextImprovementTone }))}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            >
              {TONE_LABELS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Assinatura opcional ao final das mensagens
            </label>
            <input
              type="text"
              value={form.signatureSuffix}
              onChange={(e) => setForm((p) => ({ ...p, signatureSuffix: e.target.value }))}
              placeholder="Ex.: Equipe de Atendimento"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
          </div>
        </div>

        {/* Recursos habilitados */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-800">Recursos de IA Ativos</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(
              [
                { key: 'enableTextImprovement', label: 'Melhoria de texto no WhatsApp' },
                { key: 'enableAutoReplySuggestions', label: 'Sugestão de resposta automática' },
                { key: 'enableAudioTranscription', label: 'Transcrição de áudios (Gemini)' },
                { key: 'enableSmartRouting', label: 'Roteamento inteligente de filas' },
                { key: 'enableOsDiagnosis', label: 'Diagnóstico técnico de O.S.' }
              ] as Array<{ key: keyof AiAssistantConfig; label: string }>
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-700"
              >
                <input
                  type="checkbox"
                  checked={Boolean(form[item.key])}
                  onChange={(e) => setForm((p) => ({ ...p, [item.key]: e.target.checked }))}
                  className="rounded border-slate-300 text-[#53383e] focus:ring-[#53383e]"
                />
                <span>{item.label}</span>
              </label>
            ))}

            <label className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-700">
              <input
                type="checkbox"
                checked={whatsappDeskState.autoAudioTranscriptionEnabled}
                onChange={(e) =>
                  updateWhatsAppDeskState((prev) => ({
                    ...prev,
                    autoAudioTranscriptionEnabled: e.target.checked
                  }))
                }
                className="rounded border-slate-300 text-[#53383e] focus:ring-[#53383e]"
              />
              <span>Transcrever áudios automaticamente</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Base de Conhecimento & Políticas de Atendimento
            </label>
            <textarea
              rows={4}
              value={form.companyKnowledgeBase}
              onChange={(e) => setForm((p) => ({ ...p, companyKnowledgeBase: e.target.value }))}
              placeholder="Informe horários, áreas atendidas, formas de pagamento, política de visitas e regras que a IA deve respeitar..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Diretrizes para Diagnóstico Técnico de O.S.
            </label>
            <textarea
              rows={4}
              value={form.osDiagnosisGuidelines}
              onChange={(e) => setForm((p) => ({ ...p, osDiagnosisGuidelines: e.target.value }))}
              placeholder="Instruções específicas para o engenheiro IA analisar defeitos, equipamentos e normas de segurança..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 bg-[#53383e] hover:bg-[#3f292e] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Salvar Configurações de IA
          </button>
        </div>
      </form>

      {/* Webhook de integração para Evolution API / Z-API / Meta Cloud API */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Webhook className="w-4 h-4 text-[#53383e]" />
          <h3 className="text-sm font-semibold text-slate-900">
            Webhook de Recebimento do WhatsApp (Evolution API · Z-API · Meta Cloud API)
          </h3>
        </div>
        <p className="text-xs text-slate-600">
          Aponte o webhook do seu provedor de WhatsApp para o endpoint abaixo para que novas mensagens entrem automaticamente na central de Atendimento WhatsApp persistida no MySQL.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="flex-1 min-w-[240px] px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800 break-all">
            POST {webhookUrl}
          </code>
          <button
            type="button"
            onClick={handleCopyWebhook}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedWebhook ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                URL copiada
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copiar URL
              </>
            )}
          </button>
        </div>
      </div>

      {/* Teste ao vivo da IA */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#53383e]" />
          <h3 className="text-sm font-semibold text-slate-900">Teste ao Vivo da IA Gemini</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">Rascunho de teste</label>
            <textarea
              rows={3}
              value={testInput}
              onChange={(e) => setTestInput(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
            <button
              type="button"
              onClick={() => void handleRunLiveTest()}
              disabled={testingAi || !testInput.trim()}
              className="px-3.5 py-2 bg-[#53383e] hover:bg-[#3f292e] disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              {testingAi ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Processando...
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  Testar Melhoria de Texto
                </>
              )}
            </button>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">Resposta da IA</label>
            <div className="min-h-[86px] p-3 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-700 whitespace-pre-line">
              {testError ? (
                <span className="text-rose-700 flex items-start gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  {testError}
                </span>
              ) : testOutput ? (
                testOutput
              ) : (
                <span className="text-slate-400">
                  Clique em "Testar Melhoria de Texto" para validar a resposta real da API Gemini no servidor.
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
