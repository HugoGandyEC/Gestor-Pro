import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileAudio,
  GitBranch,
  Layers,
  Loader2,
  MessageSquare,
  Mic,
  Plus,
  Route,
  Search,
  Send,
  Sparkles,
  Square,
  Upload,
  UserCheck,
  Wand2,
  Wrench,
  X
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { aiApi, type AiEngineStatus } from '../../services/api';
import { sendWhatsAppMessage } from '../../services/whatsappService';
import type {
  TextImprovementTone,
  WhatsAppConversation,
  WhatsAppConversationStatus,
  WhatsAppMessage,
  WhatsAppQueue
} from '../../types';
import { ChatbotFlowBuilder } from './ChatbotFlowBuilder';
import { QueuesConfigPanel } from './QueuesConfigPanel';
import { OsAiDiagnosisPanel } from './OsAiDiagnosisPanel';

type DeskTab = 'inbox' | 'chatbot' | 'queues' | 'osDiagnosis';

const TONE_OPTIONS: Array<{ id: TextImprovementTone; label: string }> = [
  { id: 'profissional', label: 'Profissional' },
  { id: 'amigavel', label: 'Amigável' },
  { id: 'objetivo', label: 'Objetivo' },
  { id: 'tecnico', label: 'Técnico' },
  { id: 'cobranca_educada', label: 'Cobrança' }
];

const STATUS_LABELS: Record<WhatsAppConversationStatus, string> = {
  aguardando: 'Aguardando',
  em_atendimento: 'Em atendimento',
  resolvido: 'Resolvido'
};

function formatTimeShort(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de áudio.'));
    reader.readAsDataURL(blob);
  });
}

export const WhatsAppDeskView: React.FC = () => {
  const {
    whatsappDeskState,
    updateWhatsAppDeskState,
    aiAssistantConfig,
    companySettings,
    clients,
    serviceOrders,
    employees,
    currentUser
  } = useApp();

  const [activeTab, setActiveTab] = useState<DeskTab>('inbox');
  const [selectedQueueFilter, setSelectedQueueFilter] = useState<string>('todas');
  const [statusFilter, setStatusFilter] = useState<'ativos' | 'aguardando' | 'em_atendimento' | 'resolvido' | 'todos'>('ativos');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<string>('');

  // Status da IA no servidor
  const [aiStatus, setAiStatus] = useState<AiEngineStatus | null>(null);
  useEffect(() => {
    let mounted = true;
    aiApi
      .status()
      .then((res) => {
        if (mounted) setAiStatus(res);
      })
      .catch(() => {
        if (mounted) setAiStatus(null);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Modal de nova conversa
  const [isNewConvOpen, setIsNewConvOpen] = useState(false);
  const [newConvClientId, setNewConvClientId] = useState('');
  const [newConvName, setNewConvName] = useState('');
  const [newConvPhone, setNewConvPhone] = useState('');
  const [newConvOrderId, setNewConvOrderId] = useState('');
  const [newConvQueueId, setNewConvQueueId] = useState('');
  const [newConvInitialMessage, setNewConvInitialMessage] = useState('');
  const [newConvSenderMode, setNewConvSenderMode] = useState<'cliente' | 'atendente'>('cliente');

  // Composer & IA states
  const [composerText, setComposerText] = useState('');
  const [composerRole, setComposerRole] = useState<'atendente' | 'cliente'>('atendente');
  const [selectedTone, setSelectedTone] = useState<TextImprovementTone>(aiAssistantConfig.defaultTone || 'profissional');
  const [aiBusyAction, setAiBusyAction] = useState<string | null>(null);
  const [aiFeedback, setAiFeedback] = useState<{ type: 'info' | 'error'; message: string } | null>(null);
  const [transcribingMessageId, setTranscribingMessageId] = useState<string | null>(null);

  // Gravação de áudio real (MediaRecorder)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const audioUploadInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const queues = whatsappDeskState.queues;
  const conversations = whatsappDeskState.conversations;

  const filteredConversations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...conversations]
      .filter((c) => {
        if (selectedQueueFilter !== 'todas' && c.queueId !== selectedQueueFilter) return false;
        if (statusFilter === 'ativos' && c.status === 'resolvido') return false;
        if (
          statusFilter !== 'ativos' &&
          statusFilter !== 'todos' &&
          c.status !== statusFilter
        ) {
          return false;
        }
        if (!q) return true;
        return (
          c.customerName.toLowerCase().includes(q) ||
          c.customerPhone.toLowerCase().includes(q) ||
          (c.serviceOrderCode || '').toLowerCase().includes(q) ||
          c.messages.some((m) => m.text.toLowerCase().includes(q) || (m.audioTranscript || '').toLowerCase().includes(q))
        );
      })
      .sort((a, b) => String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')));
  }, [conversations, selectedQueueFilter, statusFilter, searchTerm]);

  const activeConversation = useMemo(
    () =>
      conversations.find((c) => c.id === selectedConvId) ||
      filteredConversations[0] ||
      null,
    [conversations, selectedConvId, filteredConversations]
  );

  useEffect(() => {
    if (!selectedConvId && filteredConversations[0]) {
      setSelectedConvId(filteredConversations[0].id);
    }
  }, [filteredConversations, selectedConvId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.id, activeConversation?.messages.length]);

  const pickAgentForQueue = (queue?: WhatsAppQueue): { id?: string; name?: string } => {
    if (!queue || queue.assignedEmployeeIds.length === 0 || queue.distributionRule === 'manual') {
      return {};
    }
    const candidates = employees.filter((e) => queue.assignedEmployeeIds.includes(e.id));
    if (candidates.length === 0) return {};

    if (queue.distributionRule === 'menor_carga') {
      const sorted = [...candidates].sort((a, b) => {
        const countA = conversations.filter((c) => c.assignedEmployeeId === a.id && c.status !== 'resolvido').length;
        const countB = conversations.filter((c) => c.assignedEmployeeId === b.id && c.status !== 'resolvido').length;
        return countA - countB;
      });
      return { id: sorted[0].id, name: sorted[0].name };
    }

    // round_robin baseado na quantidade total de conversas nesta fila
    const queueCount = conversations.filter((c) => c.queueId === queue.id).length;
    const picked = candidates[queueCount % candidates.length];
    return { id: picked.id, name: picked.name };
  };

  const updateConversation = (convId: string, updater: (conv: WhatsAppConversation) => WhatsAppConversation) => {
    updateWhatsAppDeskState((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) => (c.id === convId ? updater(c) : c))
    }));
  };

  const handleSelectConversation = (conv: WhatsAppConversation) => {
    setSelectedConvId(conv.id);
    setAiFeedback(null);
    if (conv.unreadCount > 0) {
      updateConversation(conv.id, (c) => ({ ...c, unreadCount: 0 }));
    }
  };

  const handleCreateConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newConvName.trim();
    const trimmedPhone = newConvPhone.trim();
    if (!trimmedName || !trimmedPhone) return;

    const nowIso = new Date().toISOString();
    const linkedOrder = serviceOrders.find((o) => o.id === newConvOrderId);
    const chosenQueue = queues.find((q) => q.id === newConvQueueId) || queues[0];
    const autoAgent = pickAgentForQueue(chosenQueue);

    const initialMessages: WhatsAppMessage[] = [];
    if (newConvInitialMessage.trim()) {
      initialMessages.push({
        id: `msg-${Date.now()}`,
        sender: newConvSenderMode,
        senderName:
          newConvSenderMode === 'atendente'
            ? currentUser?.name || 'Atendente'
            : trimmedName,
        type: 'text',
        text: newConvInitialMessage.trim(),
        timestamp: nowIso
      });
    }

    const newConv: WhatsAppConversation = {
      id: `conv-${Date.now()}`,
      customerName: trimmedName,
      customerPhone: trimmedPhone,
      clientId: newConvClientId || undefined,
      serviceOrderId: linkedOrder?.id,
      serviceOrderCode: linkedOrder?.code,
      queueId: chosenQueue?.id || 'queue-comercial',
      assignedEmployeeId: autoAgent.id,
      assignedEmployeeName: autoAgent.name,
      status: newConvSenderMode === 'cliente' ? 'aguardando' : 'em_atendimento',
      priority: 'normal',
      unreadCount: newConvSenderMode === 'cliente' ? 1 : 0,
      lastMessageAt: nowIso,
      createdAt: nowIso,
      tags: [],
      messages: initialMessages
    };

    updateWhatsAppDeskState((prev) => ({
      ...prev,
      conversations: [newConv, ...prev.conversations]
    }));

    setSelectedConvId(newConv.id);
    setIsNewConvOpen(false);
    setNewConvClientId('');
    setNewConvName('');
    setNewConvPhone('');
    setNewConvOrderId('');
    setNewConvQueueId('');
    setNewConvInitialMessage('');
  };

  const handleSendTextMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversation) return;
    const text = composerText.trim();
    if (!text) return;

    const nowIso = new Date().toISOString();
    const finalText =
      composerRole === 'atendente' && aiAssistantConfig.signatureSuffix.trim()
        ? `${text}\n\n${aiAssistantConfig.signatureSuffix.trim()}`
        : text;

    const newMsg: WhatsAppMessage = {
      id: `msg-${Date.now()}`,
      sender: composerRole,
      senderName:
        composerRole === 'atendente'
          ? activeConversation.assignedEmployeeName || currentUser?.name || 'Atendente'
          : activeConversation.customerName,
      type: 'text',
      text: finalText,
      timestamp: nowIso
    };

    updateConversation(activeConversation.id, (c) => ({
      ...c,
      status: composerRole === 'atendente' ? 'em_atendimento' : c.status === 'resolvido' ? 'aguardando' : c.status,
      lastMessageAt: nowIso,
      unreadCount: 0,
      messages: [...c.messages, newMsg]
    }));
    setComposerText('');
  };

  const buildOrderContextString = (conv: WhatsAppConversation): string => {
    const parts: string[] = [];
    const client = clients.find((c) => c.id === conv.clientId);
    if (client) {
      parts.push(`Cliente cadastrado: ${client.name} | Tel: ${client.phone}${client.city ? ` | Cidade: ${client.city}` : ''}`);
    }
    const order = serviceOrders.find((o) => o.id === conv.serviceOrderId);
    if (order) {
      const servicesSum = (order.services || []).reduce((acc, s) => acc + Number(s.price || 0), 0);
      const partsSum = (order.parts || []).reduce((acc, p) => acc + Number(p.price || 0) * Number(p.quantity || 1), 0);
      const orderTotal = Math.max(0, servicesSum + partsSum + Number(order.visitFee || 0) - Number(order.calculatedDiscount || 0));
      parts.push(
        `O.S. vinculada: ${order.code} | Equipamento: ${order.equipmentType || 'Serviço técnico'}${order.equipmentModel ? ` (${order.equipmentModel})` : ''} | Status: ${order.status.replace(/_/g, ' ')} | Descrição: ${order.description || 'Não informada'} | Total estimado: R$ ${orderTotal.toFixed(2)}`
      );
    }
    return parts.join('\n');
  };

  const handleImproveText = async (toneOverride?: TextImprovementTone) => {
    const text = composerText.trim();
    if (!text) {
      setAiFeedback({ type: 'error', message: 'Digite um rascunho de mensagem antes de melhorar com a IA.' });
      return;
    }
    const toneToUse = toneOverride || selectedTone;
    setSelectedTone(toneToUse);
    setAiBusyAction('improve');
    setAiFeedback(null);
    try {
      const res = await aiApi.improveText({
        text,
        tone: toneToUse,
        companyName: companySettings.tradeName || companySettings.companyName,
        companyInstructions: aiAssistantConfig.companyKnowledgeBase,
        customerName: activeConversation?.customerName
      });
      setComposerText(res.improvedText);
      if (res.notes) {
        setAiFeedback({ type: 'info', message: `Texto aprimorado (${toneToUse}): ${res.notes}` });
      }
    } catch (err) {
      setAiFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao melhorar texto com a IA.'
      });
    } finally {
      setAiBusyAction(null);
    }
  };

  const handleSuggestReply = async () => {
    if (!activeConversation) return;
    setAiBusyAction('suggest');
    setAiFeedback(null);
    try {
      const queue = queues.find((q) => q.id === activeConversation.queueId);
      const history = activeConversation.messages.map((m) => ({
        sender: m.sender,
        text: m.type === 'audio' && m.audioTranscript ? `[Áudio transcrito] ${m.audioTranscript}` : m.text,
        timestamp: m.timestamp
      }));

      const res = await aiApi.suggestReply({
        messages: history,
        customerName: activeConversation.customerName,
        queueName: queue?.name,
        companyName: companySettings.tradeName || companySettings.companyName,
        assistantName: aiAssistantConfig.assistantName,
        defaultTone: aiAssistantConfig.defaultTone,
        companyInstructions: aiAssistantConfig.companyKnowledgeBase,
        serviceOrderContext: buildOrderContextString(activeConversation)
      });

      setComposerRole('atendente');
      setComposerText(res.reply);
      if (res.intentSummary) {
        updateConversation(activeConversation.id, (c) => ({
          ...c,
          aiIntentSummary: res.intentSummary
        }));
      }
      setAiFeedback({
        type: 'info',
        message: `Sugestão gerada pela IA${res.intentSummary ? ` · Intenção: ${res.intentSummary}` : ''}`
      });
    } catch (err) {
      setAiFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao gerar sugestão de resposta.'
      });
    } finally {
      setAiBusyAction(null);
    }
  };

  const handleSmartRouteConversation = async () => {
    if (!activeConversation) return;
    const lastCustomerMsg = [...activeConversation.messages]
      .reverse()
      .find((m) => m.sender === 'cliente');
    const sourceText =
      lastCustomerMsg?.audioTranscript ||
      lastCustomerMsg?.text ||
      composerText.trim();

    if (!sourceText) {
      setAiFeedback({
        type: 'error',
        message: 'Esta conversa ainda não possui mensagem do cliente para classificar a fila.'
      });
      return;
    }

    setAiBusyAction('route');
    setAiFeedback(null);
    try {
      const routed = await aiApi.routeIntent({
        message: sourceText,
        queues: queues.filter((q) => q.active).map((q) => ({
          id: q.id,
          name: q.name,
          department: q.department,
          keywords: q.keywords,
          description: q.description
        })),
        companyName: companySettings.tradeName || companySettings.companyName,
        companyInstructions: aiAssistantConfig.companyKnowledgeBase
      });

      const targetQueue = queues.find((q) => q.id === routed.queueId);
      const autoAgent = pickAgentForQueue(targetQueue);
      const nowIso = new Date().toISOString();

      updateConversation(activeConversation.id, (c) => ({
        ...c,
        queueId: routed.queueId,
        assignedEmployeeId: autoAgent.id || c.assignedEmployeeId,
        assignedEmployeeName: autoAgent.name || c.assignedEmployeeName,
        aiIntentSummary: routed.reason,
        messages: [
          ...c.messages,
          {
            id: `sys-${Date.now()}`,
            sender: 'sistema',
            type: 'text',
            text: `Roteado pela IA para "${routed.queueName}" (${routed.confidence}% de confiança)${autoAgent.name ? ` · Atendente: ${autoAgent.name}` : ''}. Motivo: ${routed.reason}`,
            timestamp: nowIso
          }
        ]
      }));

      if (routed.suggestedReply && !composerText.trim()) {
        setComposerRole('atendente');
        setComposerText(routed.suggestedReply);
      }

      setAiFeedback({
        type: 'info',
        message: `Conversa roteada para ${routed.queueName} (${routed.confidence}%).`
      });
    } catch (err) {
      setAiFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao rotear conversa com IA.'
      });
    } finally {
      setAiBusyAction(null);
    }
  };

  const transcribeMessageAudio = async (convId: string, msgId: string, dataUrl: string, mimeType: string) => {
    setTranscribingMessageId(msgId);
    setAiFeedback(null);
    try {
      const conv = conversations.find((c) => c.id === convId);
      const res = await aiApi.transcribeAudio({
        audioBase64: dataUrl,
        mimeType,
        customerName: conv?.customerName,
        companyName: companySettings.tradeName || companySettings.companyName,
        companyInstructions: aiAssistantConfig.companyKnowledgeBase,
        generateReply: true
      });

      updateConversation(convId, (c) => ({
        ...c,
        aiIntentSummary: res.summary || c.aiIntentSummary,
        messages: c.messages.map((m) =>
          m.id === msgId
            ? {
                ...m,
                audioTranscript: res.transcript,
                audioSummary: res.summary
              }
            : m
        )
      }));

      if (res.suggestedReply) {
        setComposerRole('atendente');
        setComposerText(res.suggestedReply);
        setAiFeedback({
          type: 'info',
          message: 'Áudio transcrito com Gemini e resposta sugerida preenchida no campo de envio.'
        });
      }
    } catch (err) {
      setAiFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Erro ao transcrever áudio com IA.'
      });
    } finally {
      setTranscribingMessageId(null);
    }
  };

  const attachAudioBlob = async (blob: Blob, durationSec?: number) => {
    if (!activeConversation) return;
    try {
      const dataUrl = await readBlobAsDataUrl(blob);
      const mimeType = (blob.type || 'audio/webm').split(';')[0];
      const nowIso = new Date().toISOString();
      const msgId = `audio-${Date.now()}`;

      const audioMsg: WhatsAppMessage = {
        id: msgId,
        sender: composerRole,
        senderName:
          composerRole === 'atendente'
            ? activeConversation.assignedEmployeeName || currentUser?.name || 'Atendente'
            : activeConversation.customerName,
        type: 'audio',
        text: 'Mensagem de áudio',
        timestamp: nowIso,
        audioDataUrl: dataUrl,
        audioMimeType: mimeType,
        audioDurationSec: durationSec
      };

      updateConversation(activeConversation.id, (c) => ({
        ...c,
        lastMessageAt: nowIso,
        messages: [...c.messages, audioMsg]
      }));

      if (aiAssistantConfig.enableAudioTranscription && whatsappDeskState.autoAudioTranscriptionEnabled) {
        await transcribeMessageAudio(activeConversation.id, msgId, dataUrl, mimeType);
      }
    } catch (err) {
      setAiFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Não foi possível anexar o áudio.'
      });
    }
  };

  const handleToggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      if (recordingTimerRef.current) {
        window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      return;
    }

    if (!activeConversation) {
      setAiFeedback({ type: 'error', message: 'Selecione ou crie uma conversa antes de gravar áudio.' });
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setAiFeedback({
        type: 'error',
        message: 'Gravação de microfone indisponível neste navegador. Use o botão "Enviar Áudio" para fazer upload de um arquivo.'
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordedChunksRef.current = [];
      const startedAt = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        void attachAudioBlob(blob, durationSec);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingSeconds(0);
      setIsRecording(true);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setAiFeedback({
        type: 'error',
        message: 'Permissão de microfone negada. Libere o microfone no navegador ou envie um arquivo de áudio.'
      });
    }
  };

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeConversation) return;
    await attachAudioBlob(file);
  };

  const openCount = conversations.filter((c) => c.status !== 'resolvido').length;
  const waitingCount = conversations.filter((c) => c.status === 'aguardando').length;

  return (
    <div className="space-y-5">
      {/* Cabeçalho compacto no padrão FIRE GESTÃO (2 palavras + subtítulo limpo) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 whitespace-nowrap tracking-tight">
              Atendimento WhatsApp
            </h1>
            <span className="text-xs text-slate-500 tabular-nums">
              {openCount} abertas · {waitingCount} aguardando · {queues.filter((q) => q.active).length} filas
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-2xl line-clamp-2">
            Atenda todos os clientes no mesmo WhatsApp com filas, roteamento, chatbot visual, melhoria de texto e transcrição de áudios com IA Gemini.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {aiStatus && (
            <span className="text-xs text-slate-600 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
              IA Gemini: <strong className={aiStatus.configured ? 'text-emerald-700' : 'text-amber-700'}>
                {aiStatus.configured ? 'Pronta' : 'Chave pendente no .env'}
              </strong>
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setNewConvQueueId(queues[0]?.id || '');
              setIsNewConvOpen(true);
            }}
            className="px-3.5 py-2 bg-[#53383e] hover:bg-[#3f292e] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nova Conversa
          </button>
        </div>
      </div>

      {/* Abas de navegação interna */}
      <div className="border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
        {(
          [
            { id: 'inbox', label: 'Conversas & Filas', icon: MessageSquare },
            { id: 'chatbot', label: 'Chatbot Visual', icon: GitBranch },
            { id: 'queues', label: 'Filas & Roteamento', icon: Layers },
            { id: 'osDiagnosis', label: 'Diagnóstico de O.S.', icon: Wrench }
          ] as Array<{ id: DeskTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium inline-flex items-center gap-2 border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'border-[#53383e] text-[#53383e]'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* CONTEÚDO DA ABA 1: CAIXA DE ENTRADA MULTIATENDIMENTO */}
      {activeTab === 'inbox' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[620px]">
          {/* Coluna Esquerda: Filas + Lista de Conversas */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
            <div className="p-3 border-b border-slate-200 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar cliente, telefone, O.S. ou transcrição..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={selectedQueueFilter}
                  onChange={(e) => setSelectedQueueFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                >
                  <option value="todas">Todas as filas</option>
                  {queues.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                >
                  <option value="ativos">Abertas ({openCount})</option>
                  <option value="aguardando">Aguardando ({waitingCount})</option>
                  <option value="em_atendimento">Em atendimento</option>
                  <option value="resolvido">Resolvidas</option>
                  <option value="todos">Todas</option>
                </select>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredConversations.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-xs font-medium text-slate-700">Nenhuma conversa nesta fila</p>
                  <p className="text-xs text-slate-500">
                    Clique em "Nova Conversa" para iniciar atendimento com um cliente do ERP ou conecte seu webhook em Configurações → Inteligência Artificial.
                  </p>
                </div>
              ) : (
                filteredConversations.map((conv) => {
                  const queue = queues.find((q) => q.id === conv.queueId);
                  const lastMsg = conv.messages[conv.messages.length - 1];
                  const isSelected = activeConversation?.id === conv.id;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => handleSelectConversation(conv)}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                        isSelected ? 'bg-[#53383e]/5' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-sm shrink-0"
                              style={{ backgroundColor: queue?.color || '#53383e' }}
                              title={queue?.name}
                            />
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {conv.customerName}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {queue?.name || 'Sem fila'}
                            {conv.assignedEmployeeName ? ` · ${conv.assignedEmployeeName}` : ''}
                            {conv.serviceOrderCode ? ` · ${conv.serviceOrderCode}` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {formatTimeShort(conv.lastMessageAt)}
                          </div>
                          {conv.unreadCount > 0 && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] font-semibold bg-[#53383e] text-white rounded tabular-nums">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 line-clamp-1 mt-1.5">
                        {lastMsg
                          ? lastMsg.type === 'audio'
                            ? lastMsg.audioTranscript
                              ? `Áudio: "${lastMsg.audioTranscript}"`
                              : 'Mensagem de áudio'
                            : lastMsg.text
                          : 'Conversa iniciada'}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Coluna Direita: Área de Chat + Ferramentas de IA */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
            {!activeConversation ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-10 space-y-3">
                <MessageSquare className="w-10 h-10 text-slate-300" />
                <h3 className="text-sm font-semibold text-slate-800">
                  Central Multiatendimento WhatsApp pronta
                </h3>
                <p className="text-xs text-slate-500 max-w-md">
                  Inicie uma conversa com um cliente cadastrado no FIRE GESTÃO para rotear entre filas, melhorar respostas com IA, gerar sugestões contextualizadas pela O.S. e transcrever áudios.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setNewConvQueueId(queues[0]?.id || '');
                    setIsNewConvOpen(true);
                  }}
                  className="px-4 py-2 bg-[#53383e] hover:bg-[#3f292e] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Iniciar Atendimento
                </button>
              </div>
            ) : (
              <>
                {/* Barra superior do atendimento ativo */}
                <div className="p-3.5 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-semibold text-slate-900 truncate">
                          {activeConversation.customerName}
                        </h2>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {activeConversation.customerPhone}
                        </span>
                      </div>
                      {activeConversation.aiIntentSummary && (
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          Resumo IA: {activeConversation.aiIntentSummary}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSmartRouteConversation}
                        disabled={aiBusyAction !== null || !aiAssistantConfig.enableSmartRouting}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                        title="Classificar intenção da conversa e encaminhar para a fila ideal com IA"
                      >
                        {aiBusyAction === 'route' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Route className="w-3.5 h-3.5 text-[#53383e]" />
                        )}
                        Rotear com IA
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          sendWhatsAppMessage(
                            activeConversation.customerPhone,
                            composerText.trim() ||
                              [...activeConversation.messages]
                                .reverse()
                                .find((m) => m.sender === 'atendente')?.text ||
                              `Olá ${activeConversation.customerName}!`
                          )
                        }
                        className="px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                        title="Abrir WhatsApp Web/App com a mensagem pronta"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Enviar no WhatsApp
                      </button>
                    </div>
                  </div>

                  {/* Controles de fila, atendente, O.S. vinculada e status */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <select
                      value={activeConversation.queueId}
                      onChange={(e) => {
                        const nextQ = queues.find((q) => q.id === e.target.value);
                        updateConversation(activeConversation.id, (c) => ({
                          ...c,
                          queueId: e.target.value,
                          messages: [
                            ...c.messages,
                            {
                              id: `sys-${Date.now()}`,
                              sender: 'sistema',
                              type: 'text',
                              text: `Transferido manualmente para a fila ${nextQ?.name || e.target.value}.`,
                              timestamp: new Date().toISOString()
                            }
                          ]
                        }));
                      }}
                      className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#53383e]"
                      title="Fila de atendimento"
                    >
                      {queues.map((q) => (
                        <option key={q.id} value={q.id}>
                          Fila: {q.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={activeConversation.assignedEmployeeId || ''}
                      onChange={(e) => {
                        const emp = employees.find((em) => em.id === e.target.value);
                        updateConversation(activeConversation.id, (c) => ({
                          ...c,
                          assignedEmployeeId: emp?.id,
                          assignedEmployeeName: emp?.name
                        }));
                      }}
                      className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#53383e]"
                      title="Atendente responsável"
                    >
                      <option value="">Sem atendente fixo</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={activeConversation.serviceOrderId || ''}
                      onChange={(e) => {
                        const ord = serviceOrders.find((o) => o.id === e.target.value);
                        updateConversation(activeConversation.id, (c) => ({
                          ...c,
                          serviceOrderId: ord?.id,
                          serviceOrderCode: ord?.code
                        }));
                      }}
                      className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#53383e]"
                      title="Ordem de Serviço vinculada"
                    >
                      <option value="">Vincular O.S. (opcional)</option>
                      {serviceOrders.slice(0, 40).map((ord) => (
                        <option key={ord.id} value={ord.id}>
                          {ord.code} · {ord.clientName}
                        </option>
                      ))}
                    </select>

                    <select
                      value={activeConversation.status}
                      onChange={(e) =>
                        updateConversation(activeConversation.id, (c) => ({
                          ...c,
                          status: e.target.value as WhatsAppConversationStatus
                        }))
                      }
                      className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#53383e]"
                      title="Status da conversa"
                    >
                      {Object.entries(STATUS_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Feed de mensagens */}
                <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[400px] bg-[#f7f7f5]">
                  {activeConversation.messages.length === 0 ? (
                    <div className="text-center text-xs text-slate-400 py-12">
                      Nenhuma mensagem registrada ainda. Escreva abaixo, grave ou envie um áudio para transcrever com IA.
                    </div>
                  ) : (
                    activeConversation.messages.map((msg) => {
                      if (msg.sender === 'sistema') {
                        return (
                          <div key={msg.id} className="flex justify-center">
                            <div className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-md px-3 py-1 text-center max-w-lg">
                              {msg.text}
                            </div>
                          </div>
                        );
                      }

                      const isOutgoing = msg.sender === 'atendente' || msg.sender === 'bot';
                      const isTranscribing = transcribingMessageId === msg.id;

                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isOutgoing ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs space-y-2 ${
                              isOutgoing
                                ? 'bg-[#53383e] text-white'
                                : 'bg-white text-slate-800 border border-slate-200'
                            }`}
                          >
                            <div
                              className={`flex items-center justify-between gap-4 text-[10px] ${
                                isOutgoing ? 'text-white/75' : 'text-slate-400'
                              }`}
                            >
                              <span className="font-medium inline-flex items-center gap-1">
                                {msg.sender === 'bot' && <Bot className="w-3 h-3" />}
                                {msg.senderName || (isOutgoing ? 'Atendente' : activeConversation.customerName)}
                              </span>
                              <span className="tabular-nums">{formatTimeShort(msg.timestamp)}</span>
                            </div>

                            {msg.type === 'audio' ? (
                              <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                  <FileAudio className="w-4 h-4 shrink-0" />
                                  <span className="font-medium">
                                    Áudio{msg.audioDurationSec ? ` (${msg.audioDurationSec}s)` : ''}
                                  </span>
                                </div>

                                {msg.audioDataUrl && (
                                  <audio
                                    controls
                                    src={msg.audioDataUrl}
                                    className="w-full max-w-[260px] h-8"
                                  />
                                )}

                                {msg.audioTranscript ? (
                                  <div
                                    className={`p-2.5 rounded-lg text-xs leading-relaxed ${
                                      isOutgoing
                                        ? 'bg-black/20 text-white'
                                        : 'bg-slate-50 border border-slate-200 text-slate-700'
                                    }`}
                                  >
                                    <div className="text-[10px] font-semibold uppercase tracking-wide opacity-75 mb-1">
                                      Transcrição IA Gemini
                                    </div>
                                    <p className="whitespace-pre-line">{msg.audioTranscript}</p>
                                    {msg.audioSummary && (
                                      <div className="mt-1.5 pt-1.5 border-t border-current/15 text-[11px] opacity-85">
                                        Resumo: {msg.audioSummary}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  msg.audioDataUrl && (
                                    <button
                                      type="button"
                                      disabled={isTranscribing}
                                      onClick={() =>
                                        void transcribeMessageAudio(
                                          activeConversation.id,
                                          msg.id,
                                          msg.audioDataUrl || '',
                                          msg.audioMimeType || 'audio/webm'
                                        )
                                      }
                                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                                        isOutgoing
                                          ? 'bg-white/15 hover:bg-white/25 text-white'
                                          : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                                      }`}
                                    >
                                      {isTranscribing ? (
                                        <>
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                          Transcrevendo áudio...
                                        </>
                                      ) : (
                                        <>
                                          <Sparkles className="w-3 h-3" />
                                          Transcrever áudio com IA
                                        </>
                                      )}
                                    </button>
                                  )
                                )}
                              </div>
                            ) : (
                              <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Feedback inline da IA */}
                {aiFeedback && (
                  <div
                    className={`px-4 py-2 text-xs flex items-center justify-between gap-2 border-t ${
                      aiFeedback.type === 'error'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      {aiFeedback.type === 'error' ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                      )}
                      {aiFeedback.message}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAiFeedback(null)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Barra de ferramentas de IA (Melhorar texto + Sugerir resposta + Áudio) */}
                <div className="px-3.5 py-2 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={aiBusyAction !== null || !aiAssistantConfig.enableTextImprovement}
                      onClick={() => void handleImproveText()}
                      className="px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {aiBusyAction === 'improve' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5 text-[#53383e]" />
                      )}
                      Melhorar Texto
                    </button>

                    <select
                      value={selectedTone}
                      onChange={(e) => setSelectedTone(e.target.value as TextImprovementTone)}
                      className="px-2 py-1 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#53383e]"
                      title="Tom de reescrita da IA"
                    >
                      {TONE_OPTIONS.map((t) => (
                        <option key={t.id} value={t.id}>
                          Tom: {t.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={aiBusyAction !== null || !aiAssistantConfig.enableAutoReplySuggestions}
                      onClick={() => void handleSuggestReply()}
                      className="px-2.5 py-1 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-50 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {aiBusyAction === 'suggest' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#53383e]" />
                      )}
                      Sugerir Resposta IA
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleRecording()}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border inline-flex items-center gap-1.5 cursor-pointer ${
                        isRecording
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          Parar ({recordingSeconds}s)
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5" />
                          Gravar Áudio
                        </>
                      )}
                    </button>

                    <input
                      ref={audioUploadInputRef}
                      type="file"
                      accept="audio/*,.ogg,.mp3,.wav,.m4a,.webm"
                      onChange={handleAudioFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => audioUploadInputRef.current?.click()}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                      title="Enviar arquivo de áudio do WhatsApp para transcrever com IA"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Transcrever Áudio
                    </button>
                  </div>
                </div>

                {/* Campo de composição e envio */}
                <form
                  onSubmit={handleSendTextMessage}
                  className="p-3 border-t border-slate-200 bg-white space-y-2"
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <div className="flex items-center gap-3">
                      <span>Registrar como:</span>
                      <label className="inline-flex items-center gap-1 cursor-pointer text-slate-700">
                        <input
                          type="radio"
                          checked={composerRole === 'atendente'}
                          onChange={() => setComposerRole('atendente')}
                          className="text-[#53383e]"
                        />
                        Atendente
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer text-slate-700">
                        <input
                          type="radio"
                          checked={composerRole === 'cliente'}
                          onChange={() => setComposerRole('cliente')}
                          className="text-[#53383e]"
                        />
                        Mensagem recebida do Cliente
                      </label>
                    </div>
                    {activeConversation.serviceOrderCode && (
                      <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                        <ClipboardList className="w-3.5 h-3.5" />
                        {activeConversation.serviceOrderCode}
                      </span>
                    )}
                  </div>

                  <div className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={composerText}
                      onChange={(e) => setComposerText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendTextMessage(e);
                        }
                      }}
                      placeholder={
                        composerRole === 'atendente'
                          ? 'Digite sua resposta ou use "Melhorar Texto" / "Sugerir Resposta IA"...'
                          : 'Cole a mensagem recebida do cliente no WhatsApp para testar roteamento e IA...'
                      }
                      className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e] resize-none"
                    />
                    <button
                      type="submit"
                      disabled={!composerText.trim()}
                      className="px-4 py-2.5 bg-[#53383e] hover:bg-[#3f292e] disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Send className="w-4 h-4" />
                      Enviar
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ABA 2: CHATBOT VISUAL */}
      {activeTab === 'chatbot' && <ChatbotFlowBuilder />}

      {/* ABA 3: FILAS & ROTEAMENTO */}
      {activeTab === 'queues' && <QueuesConfigPanel />}

      {/* ABA 4: DIAGNÓSTICO DE O.S. COM IA */}
      {activeTab === 'osDiagnosis' && <OsAiDiagnosisPanel />}

      {/* MODAL NOVA CONVERSA */}
      {isNewConvOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateConversation}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#53383e]" />
                <h3 className="text-sm font-semibold text-slate-900">Nova Conversa no WhatsApp</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsNewConvOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {clients.length > 0 && (
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Selecionar cliente já cadastrado (opcional)
                </label>
                <select
                  value={newConvClientId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNewConvClientId(id);
                    const cl = clients.find((c) => c.id === id);
                    if (cl) {
                      setNewConvName(cl.name);
                      setNewConvPhone(cl.phone || '');
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                >
                  <option value="">Informar contato manualmente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `· ${c.phone}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Nome do Cliente *</label>
                <input
                  type="text"
                  value={newConvName}
                  onChange={(e) => setNewConvName(e.target.value)}
                  placeholder="Nome completo"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">WhatsApp (com DDD) *</label>
                <input
                  type="text"
                  value={newConvPhone}
                  onChange={(e) => setNewConvPhone(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Fila Inicial</label>
                <select
                  value={newConvQueueId}
                  onChange={(e) => setNewConvQueueId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                >
                  {queues.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Vincular O.S. (opcional)</label>
                <select
                  value={newConvOrderId}
                  onChange={(e) => setNewConvOrderId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                >
                  <option value="">Sem O.S. vinculada</option>
                  {serviceOrders.slice(0, 40).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} · {o.clientName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-medium text-slate-700">
                  Primeira mensagem (opcional)
                </label>
                <div className="flex items-center gap-3 text-[11px] text-slate-600">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      checked={newConvSenderMode === 'cliente'}
                      onChange={() => setNewConvSenderMode('cliente')}
                    />
                    Do cliente
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      checked={newConvSenderMode === 'atendente'}
                      onChange={() => setNewConvSenderMode('atendente')}
                    />
                    Do atendente
                  </label>
                </div>
              </div>
              <textarea
                rows={3}
                value={newConvInitialMessage}
                onChange={(e) => setNewConvInitialMessage(e.target.value)}
                placeholder="Ex.: Olá, minha bomba da piscina parou de puxar água e está fazendo barulho..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsNewConvOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-[#53383e] hover:bg-[#3f292e] rounded-lg cursor-pointer"
              >
                Abrir Atendimento
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
