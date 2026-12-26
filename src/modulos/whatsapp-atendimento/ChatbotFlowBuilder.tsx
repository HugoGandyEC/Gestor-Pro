import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  Bot,
  GitBranch,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trash2
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { aiApi } from '../../services/api';
import type { ChatbotFlowNode, ChatbotFlowOption, ChatbotNodeKind } from '../../types';

const NODE_KIND_LABELS: Record<ChatbotNodeKind, string> = {
  saudacao: 'Saudação Inicial',
  menu: 'Menu de Opções',
  roteamento_fila: 'Direcionar para Fila',
  consulta_os: 'Consulta de O.S. (ERP)',
  ia_resposta: 'Resposta Automática IA',
  transferencia_humano: 'Transferir para Humano',
  fora_horario: 'Fora do Horário'
};

interface SimMessage {
  id: string;
  sender: 'bot' | 'cliente' | 'sistema';
  text: string;
}

export const ChatbotFlowBuilder: React.FC = () => {
  const { whatsappDeskState, updateWhatsAppDeskState, serviceOrders, companySettings, aiAssistantConfig } = useApp();
  const nodes = whatsappDeskState.chatbotNodes;
  const queues = whatsappDeskState.queues;

  const [selectedNodeId, setSelectedNodeId] = useState<string>(() => nodes[0]?.id || '');
  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || nodes[0] || null,
    [nodes, selectedNodeId]
  );

  // Simulador ao vivo do fluxo
  const startNode = useMemo(() => nodes.find((n) => n.isStart) || nodes[0] || null, [nodes]);
  const [simNodeId, setSimNodeId] = useState<string>(startNode?.id || '');
  const [simInput, setSimInput] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simMessages, setSimMessages] = useState<SimMessage[]>(() =>
    startNode
      ? [
          {
            id: 'sim-0',
            sender: 'bot',
            text: formatNodeDisplayText(startNode)
          }
        ]
      : []
  );

  function formatNodeDisplayText(node: ChatbotFlowNode): string {
    if (node.kind === 'menu' && node.options.length > 0) {
      const opts = node.options.map((o) => `${o.key}. ${o.label}`).join('\n');
      return `${node.message}\n\n${opts}`;
    }
    return node.message;
  }

  const updateNode = (id: string, patch: Partial<ChatbotFlowNode>) => {
    updateWhatsAppDeskState((prev) => ({
      ...prev,
      chatbotNodes: prev.chatbotNodes.map((n) => (n.id === id ? { ...n, ...patch } : n))
    }));
  };

  const handleAddNode = (kind: ChatbotNodeKind) => {
    const newId = `node-${Date.now()}`;
    const newNode: ChatbotFlowNode = {
      id: newId,
      title: NODE_KIND_LABELS[kind],
      kind,
      active: true,
      message:
        kind === 'menu'
          ? 'Escolha uma das opções abaixo:'
          : kind === 'ia_resposta'
          ? 'Descreva sua dúvida que nosso Assistente IA responderá imediatamente.'
          : 'Mensagem deste passo do atendimento automático.',
      targetQueueId: queues[0]?.id,
      options:
        kind === 'menu'
          ? [{ id: `opt-${Date.now()}`, key: '1', label: 'Nova opção', targetQueueId: queues[0]?.id }]
          : []
    };
    updateWhatsAppDeskState((prev) => ({
      ...prev,
      chatbotNodes: [...prev.chatbotNodes, newNode]
    }));
    setSelectedNodeId(newId);
  };

  const handleDeleteNode = (id: string) => {
    if (nodes.length <= 1) return;
    const nextNodes = nodes.filter((n) => n.id !== id);
    updateWhatsAppDeskState((prev) => ({
      ...prev,
      chatbotNodes: prev.chatbotNodes
        .filter((n) => n.id !== id)
        .map((n) => ({
          ...n,
          nextNodeId: n.nextNodeId === id ? undefined : n.nextNodeId,
          options: n.options.map((o) => (o.nextNodeId === id ? { ...o, nextNodeId: undefined } : o))
        }))
    }));
    setSelectedNodeId(nextNodes[0]?.id || '');
  };

  const handleAddOption = (node: ChatbotFlowNode) => {
    const nextKey = String(node.options.length + 1);
    const newOpt: ChatbotFlowOption = {
      id: `opt-${Date.now()}`,
      key: nextKey,
      label: `Opção ${nextKey}`,
      targetQueueId: queues[0]?.id
    };
    updateNode(node.id, { options: [...node.options, newOpt] });
  };

  const handleUpdateOption = (node: ChatbotFlowNode, optId: string, patch: Partial<ChatbotFlowOption>) => {
    updateNode(node.id, {
      options: node.options.map((o) => (o.id === optId ? { ...o, ...patch } : o))
    });
  };

  const handleRemoveOption = (node: ChatbotFlowNode, optId: string) => {
    updateNode(node.id, {
      options: node.options.filter((o) => o.id !== optId)
    });
  };

  const resetSimulator = () => {
    const initial = nodes.find((n) => n.isStart) || nodes[0];
    setSimNodeId(initial?.id || '');
    setSimMessages(
      initial ? [{ id: `sim-${Date.now()}`, sender: 'bot', text: formatNodeDisplayText(initial) }] : []
    );
  };

  const handleSimulatorSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = simInput.trim();
    if (!trimmed || simLoading) return;

    const currentNode = nodes.find((n) => n.id === simNodeId) || startNode;
    const userMsg: SimMessage = { id: `u-${Date.now()}`, sender: 'cliente', text: trimmed };
    setSimMessages((prev) => [...prev, userMsg]);
    setSimInput('');

    if (!currentNode) return;

    // 1. Se o nó atual é Menu, tenta casar pela chave (1, 2, 3...) ou texto da opção
    if (currentNode.kind === 'menu' && currentNode.options.length > 0) {
      const matched = currentNode.options.find(
        (o) =>
          o.key.toLowerCase() === trimmed.toLowerCase() ||
          trimmed.toLowerCase().includes(o.label.toLowerCase().slice(0, 8))
      );

      if (matched) {
        const nextNode = matched.nextNodeId ? nodes.find((n) => n.id === matched.nextNodeId) : undefined;
        const targetQueue = queues.find((q) => q.id === (matched.targetQueueId || nextNode?.targetQueueId));
        if (nextNode) {
          setSimNodeId(nextNode.id);
          setSimMessages((prev) => [
            ...prev,
            { id: `b-${Date.now()}`, sender: 'bot', text: formatNodeDisplayText(nextNode) },
            ...(targetQueue
              ? [{ id: `s-${Date.now() + 1}`, sender: 'sistema' as const, text: `Fila definida: ${targetQueue.name}` }]
              : [])
          ]);
          return;
        }
        if (targetQueue) {
          setSimMessages((prev) => [
            ...prev,
            { id: `b-${Date.now()}`, sender: 'bot', text: targetQueue.greetingMessage },
            { id: `s-${Date.now() + 1}`, sender: 'sistema', text: `Roteado para a fila ${targetQueue.name}` }
          ]);
          return;
        }
      }
    }

    // 2. Se o nó atual consulta OS real no ERP
    if (currentNode.kind === 'consulta_os') {
      const normalized = trimmed.toLowerCase();
      const foundOrder = serviceOrders.find(
        (o) =>
          String(o.code || '').toLowerCase().includes(normalized) ||
          normalized.includes(String(o.code || '').toLowerCase())
      );
      if (foundOrder) {
        setSimMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now()}`,
            sender: 'bot',
            text: `Encontrei a O.S. ${foundOrder.code} (${foundOrder.clientName}).\nEquipamento/Serviço: ${foundOrder.equipmentType || foundOrder.description || 'Serviço técnico'}\nStatus atual: ${foundOrder.status.replace(/_/g, ' ')}.`
          }
        ]);
        return;
      }
      if (currentNode.nextNodeId) {
        const nextNode = nodes.find((n) => n.id === currentNode.nextNodeId);
        if (nextNode) {
          setSimNodeId(nextNode.id);
          setSimMessages((prev) => [
            ...prev,
            { id: `b-${Date.now()}`, sender: 'bot', text: formatNodeDisplayText(nextNode) }
          ]);
          return;
        }
      }
    }

    // 3. Se o nó é IA ou não houve match exato no menu, aciona a IA Gemini real
    setSimLoading(true);
    try {
      if (currentNode.kind === 'ia_resposta') {
        const res = await aiApi.suggestReply({
          messages: [
            ...simMessages.map((m) => ({ sender: m.sender, text: m.text })),
            { sender: 'cliente', text: trimmed }
          ],
          companyName: companySettings.tradeName || companySettings.companyName,
          assistantName: aiAssistantConfig.assistantName,
          defaultTone: aiAssistantConfig.defaultTone,
          companyInstructions: [aiAssistantConfig.companyKnowledgeBase, currentNode.aiPromptHint]
            .filter(Boolean)
            .join('\n')
        });
        setSimMessages((prev) => [
          ...prev,
          { id: `ai-${Date.now()}`, sender: 'bot', text: res.reply }
        ]);
      } else {
        const routed = await aiApi.routeIntent({
          message: trimmed,
          queues: queues.map((q) => ({
            id: q.id,
            name: q.name,
            department: q.department,
            keywords: q.keywords,
            description: q.description
          })),
          companyName: companySettings.tradeName || companySettings.companyName,
          companyInstructions: aiAssistantConfig.companyKnowledgeBase
        });
        setSimMessages((prev) => [
          ...prev,
          { id: `ai-${Date.now()}`, sender: 'bot', text: routed.suggestedReply },
          {
            id: `sys-${Date.now() + 1}`,
            sender: 'sistema',
            text: `IA classificou para "${routed.queueName}" (${routed.confidence}%): ${routed.reason}`
          }
        ]);
      }
    } catch (err) {
      setSimMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'sistema',
          text: err instanceof Error ? err.message : 'Erro ao executar resposta da IA no simulador.'
        }
      ]);
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Coluna 1: Mapa Visual do Fluxo */}
      <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Fluxo Visual do Chatbot</h2>
            <p className="text-xs text-slate-500">Clique em qualquer bloco para editar suas conexões.</p>
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={whatsappDeskState.autoChatbotEnabled}
              onChange={(e) =>
                updateWhatsAppDeskState((prev) => ({
                  ...prev,
                  autoChatbotEnabled: e.target.checked
                }))
              }
              className="rounded border-slate-300 text-[#53383e] focus:ring-[#53383e]"
            />
            Ativo
          </label>
        </div>

        {/* Paleta rápida para adicionar bloco */}
        <div className="flex flex-wrap gap-1.5 pb-3 border-b border-slate-100">
          {(
            ['menu', 'roteamento_fila', 'ia_resposta', 'consulta_os', 'transferencia_humano', 'fora_horario'] as ChatbotNodeKind[]
          ).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => handleAddNode(kind)}
              className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              {NODE_KIND_LABELS[kind]}
            </button>
          ))}
        </div>

        {/* Diagrama em árvore/etapas conectado */}
        <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
          {nodes.map((node, index) => {
            const isSelected = selectedNode?.id === node.id;
            const targetQueue = queues.find((q) => q.id === node.targetQueueId);
            return (
              <div key={node.id} className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedNodeId(node.id)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#53383e] bg-[#53383e]/5'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  } ${!node.active ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-500">
                      {node.isStart ? 'Início · ' : ''}
                      {NODE_KIND_LABELS[node.kind]}
                    </span>
                    <span className="text-[10px] text-slate-400 tabular-nums">#{index + 1}</span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5 truncate">
                    {node.title}
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2 mt-1">{node.message}</p>

                  {node.options.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-slate-100 space-y-1">
                      {node.options.map((opt) => {
                        const next = nodes.find((n) => n.id === opt.nextNodeId);
                        const q = queues.find((qq) => qq.id === opt.targetQueueId);
                        return (
                          <div
                            key={opt.id}
                            className="text-[11px] text-slate-600 flex items-center justify-between gap-2"
                          >
                            <span className="truncate">
                              <strong className="font-mono text-slate-800">{opt.key}</strong> · {opt.label}
                            </span>
                            <span className="text-[10px] text-slate-400 truncate">
                              → {next?.title || q?.name || 'Sem destino'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {node.options.length === 0 && (targetQueue || node.nextNodeId) && (
                    <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                      {targetQueue ? `Fila: ${targetQueue.name}` : ''}
                      {targetQueue && node.nextNodeId ? ' · ' : ''}
                      {node.nextNodeId
                        ? `Próximo: ${nodes.find((n) => n.id === node.nextNodeId)?.title || ''}`
                        : ''}
                    </div>
                  )}
                </button>
                {index < nodes.length - 1 && (
                  <div className="flex justify-center">
                    <ArrowDown className="w-3.5 h-3.5 text-slate-300" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Coluna 2: Inspetor / Editor do Bloco Selecionado */}
      <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        {!selectedNode ? (
          <div className="text-sm text-slate-500 py-10 text-center">
            Selecione um bloco do fluxo à esquerda para editar.
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[#53383e]" />
                <h3 className="text-sm font-semibold text-slate-900">Editar Bloco</h3>
              </div>
              {nodes.length > 1 && !selectedNode.isStart && (
                <button
                  type="button"
                  onClick={() => handleDeleteNode(selectedNode.id)}
                  className="text-xs text-rose-600 hover:text-rose-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remover
                </button>
              )}
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Título do Bloco</label>
                <input
                  type="text"
                  value={selectedNode.title}
                  onChange={(e) => updateNode(selectedNode.id, { title: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Tipo de Ação</label>
                  <select
                    value={selectedNode.kind}
                    onChange={(e) => updateNode(selectedNode.id, { kind: e.target.value as ChatbotNodeKind })}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                  >
                    {Object.entries(NODE_KIND_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">Fila de Destino</label>
                  <select
                    value={selectedNode.targetQueueId || ''}
                    onChange={(e) =>
                      updateNode(selectedNode.id, { targetQueueId: e.target.value || undefined })
                    }
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                  >
                    <option value="">Nenhuma fila fixa</option>
                    {queues.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  Mensagem enviada ao cliente
                </label>
                <textarea
                  rows={4}
                  value={selectedNode.message}
                  onChange={(e) => updateNode(selectedNode.id, { message: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e] resize-y"
                />
              </div>

              {selectedNode.kind === 'ia_resposta' && (
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Instrução adicional para a IA neste bloco
                  </label>
                  <textarea
                    rows={2}
                    value={selectedNode.aiPromptHint || ''}
                    onChange={(e) => updateNode(selectedNode.id, { aiPromptHint: e.target.value })}
                    placeholder="Ex.: Se o cliente perguntar sobre instalação, peça o endereço e foto do quadro elétrico."
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                  />
                </div>
              )}

              {selectedNode.kind !== 'menu' && (
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Próximo Bloco (opcional)
                  </label>
                  <select
                    value={selectedNode.nextNodeId || ''}
                    onChange={(e) =>
                      updateNode(selectedNode.id, { nextNodeId: e.target.value || undefined })
                    }
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                  >
                    <option value="">Encerrar etapa / aguardar humano</option>
                    {nodes
                      .filter((n) => n.id !== selectedNode.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.title}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {selectedNode.kind === 'menu' && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">
                      Opções do Menu ({selectedNode.options.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddOption(selectedNode)}
                      className="text-xs font-medium text-[#53383e] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Adicionar opção
                    </button>
                  </div>

                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {selectedNode.options.map((opt) => (
                      <div key={opt.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={opt.key}
                            onChange={(e) =>
                              handleUpdateOption(selectedNode, opt.id, { key: e.target.value })
                            }
                            className="w-11 px-2 py-1 text-xs font-mono text-center bg-white border border-slate-200 rounded"
                            placeholder="1"
                          />
                          <input
                            type="text"
                            value={opt.label}
                            onChange={(e) =>
                              handleUpdateOption(selectedNode, opt.id, { label: e.target.value })
                            }
                            className="flex-1 px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                            placeholder="Texto da opção"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveOption(selectedNode, opt.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={opt.nextNodeId || ''}
                            onChange={(e) =>
                              handleUpdateOption(selectedNode, opt.id, {
                                nextNodeId: e.target.value || undefined
                              })
                            }
                            className="px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                          >
                            <option value="">Ir para bloco...</option>
                            {nodes
                              .filter((n) => n.id !== selectedNode.id)
                              .map((n) => (
                                <option key={n.id} value={n.id}>
                                  {n.title}
                                </option>
                              ))}
                          </select>
                          <select
                            value={opt.targetQueueId || ''}
                            onChange={(e) =>
                              handleUpdateOption(selectedNode, opt.id, {
                                targetQueueId: e.target.value || undefined
                              })
                            }
                            className="px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                          >
                            <option value="">Fila destino...</option>
                            {queues.map((q) => (
                              <option key={q.id} value={q.id}>
                                {q.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedNode.active}
                    onChange={(e) => updateNode(selectedNode.id, { active: e.target.checked })}
                    className="rounded border-slate-300 text-[#53383e]"
                  />
                  Bloco ativo no fluxo
                </label>
                {!selectedNode.isStart && (
                  <button
                    type="button"
                    onClick={() => {
                      updateWhatsAppDeskState((prev) => ({
                        ...prev,
                        chatbotNodes: prev.chatbotNodes.map((n) => ({
                          ...n,
                          isStart: n.id === selectedNode.id
                        }))
                      }));
                    }}
                    className="text-xs font-medium text-[#53383e] hover:underline cursor-pointer"
                  >
                    Definir como bloco inicial
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Coluna 3: Simulador Interativo ao Vivo (com IA Gemini real) */}
      <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <Play className="w-4 h-4 text-[#53383e]" />
            <div>
              <div className="text-xs font-semibold text-slate-900">Simulador do Fluxo + IA</div>
              <div className="text-[11px] text-slate-500">Digite 1, 2, 3, código de O.S. ou frase livre</div>
            </div>
          </div>
          <button
            type="button"
            onClick={resetSimulator}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 rounded-md cursor-pointer"
            title="Reiniciar simulação"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 p-4 space-y-2.5 overflow-y-auto max-h-[440px] bg-[#f7f7f5]">
          {simMessages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${
                msg.sender === 'cliente'
                  ? 'justify-end'
                  : msg.sender === 'sistema'
                  ? 'justify-center'
                  : 'justify-start'
              }`}
            >
              {msg.sender === 'sistema' ? (
                <div className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-md px-2.5 py-1 text-center">
                  {msg.text}
                </div>
              ) : (
                <div
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-xs whitespace-pre-line leading-relaxed ${
                    msg.sender === 'cliente'
                      ? 'bg-[#53383e] text-white'
                      : 'bg-white text-slate-800 border border-slate-200'
                  }`}
                >
                  {msg.sender === 'bot' && (
                    <div className="text-[10px] font-medium text-slate-400 mb-1 flex items-center gap-1">
                      <Bot className="w-3 h-3" />
                      Chatbot / IA
                    </div>
                  )}
                  {msg.text}
                </div>
              )}
            </div>
          ))}
          {simLoading && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Consultando IA Gemini...
            </div>
          )}
        </div>

        <form onSubmit={handleSimulatorSend} className="p-3 border-t border-slate-200 bg-white flex items-center gap-2">
          <input
            type="text"
            value={simInput}
            onChange={(e) => setSimInput(e.target.value)}
            placeholder="Simular mensagem do cliente..."
            className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
          />
          <button
            type="submit"
            disabled={simLoading || !simInput.trim()}
            className="px-3 py-2 bg-[#53383e] hover:bg-[#3f292e] disabled:opacity-50 text-white rounded-lg cursor-pointer inline-flex items-center gap-1 text-xs font-medium"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
        <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-[#53383e]" />
          Frases livres fora do menu acionam roteamento inteligente com Gemini.
        </div>
      </div>
    </div>
  );
};
