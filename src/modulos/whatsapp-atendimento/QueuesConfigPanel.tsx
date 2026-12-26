import React, { useState } from 'react';
import {
  Clock,
  Edit2,
  Plus,
  Save,
  Trash2,
  Users,
  X
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { QueueDistributionRule, WhatsAppQueue } from '../../types';

const QUEUE_COLORS = [
  '#53383e',
  '#0f766e',
  '#b45309',
  '#4338ca',
  '#1d4ed8',
  '#be123c',
  '#3f6212'
];

const DISTRIBUTION_LABELS: Record<QueueDistributionRule, string> = {
  round_robin: 'Rodízio equilibrado (Round-Robin)',
  menor_carga: 'Menor carga de conversas abertas',
  manual: 'Atribuição manual pela equipe'
};

const EMPTY_FORM: Omit<WhatsAppQueue, 'id'> = {
  name: '',
  department: '',
  description: '',
  color: '#53383e',
  assignedEmployeeIds: [],
  distributionRule: 'round_robin',
  keywords: [],
  greetingMessage: 'Olá! Sua conversa entrou na nossa fila de atendimento. Em breve um atendente responderá.',
  awayMessage: 'Estamos fora do horário comercial no momento. Deixe sua mensagem que retornaremos em seguida.',
  businessHoursStart: '08:00',
  businessHoursEnd: '18:00',
  active: true
};

export const QueuesConfigPanel: React.FC = () => {
  const { whatsappDeskState, updateWhatsAppDeskState, employees } = useApp();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<Omit<WhatsAppQueue, 'id'>>(EMPTY_FORM);
  const [keywordsText, setKeywordsText] = useState('');

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setKeywordsText('');
    setIsFormOpen(true);
  };

  const openEdit = (q: WhatsAppQueue) => {
    setEditingId(q.id);
    setForm({
      name: q.name,
      department: q.department,
      description: q.description,
      color: q.color,
      assignedEmployeeIds: [...q.assignedEmployeeIds],
      distributionRule: q.distributionRule,
      keywords: [...q.keywords],
      greetingMessage: q.greetingMessage,
      awayMessage: q.awayMessage,
      businessHoursStart: q.businessHoursStart,
      businessHoursEnd: q.businessHoursEnd,
      active: q.active
    });
    setKeywordsText(q.keywords.join(', '));
    setIsFormOpen(true);
  };

  const toggleEmployee = (empId: string) => {
    setForm((prev) => {
      const exists = prev.assignedEmployeeIds.includes(empId);
      return {
        ...prev,
        assignedEmployeeIds: exists
          ? prev.assignedEmployeeIds.filter((id) => id !== empId)
          : [...prev.assignedEmployeeIds, empId]
      };
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;

    const keywords = keywordsText
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    const payload: WhatsAppQueue = {
      ...form,
      id: editingId || `queue-${Date.now()}`,
      name: form.name.trim(),
      department: form.department.trim() || 'Atendimento',
      keywords
    };

    updateWhatsAppDeskState((prev) => {
      const exists = prev.queues.some((q) => q.id === payload.id);
      return {
        ...prev,
        queues: exists
          ? prev.queues.map((q) => (q.id === payload.id ? payload : q))
          : [...prev.queues, payload]
      };
    });
    setIsFormOpen(false);
  };

  const handleDelete = (id: string) => {
    if (whatsappDeskState.queues.length <= 1) return;
    const fallbackQueueId = whatsappDeskState.queues.find((q) => q.id !== id)?.id || '';
    updateWhatsAppDeskState((prev) => ({
      ...prev,
      queues: prev.queues.filter((q) => q.id !== id),
      conversations: prev.conversations.map((c) =>
        c.queueId === id ? { ...c, queueId: fallbackQueueId } : c
      )
    }));
  };

  const toggleActive = (id: string) => {
    updateWhatsAppDeskState((prev) => ({
      ...prev,
      queues: prev.queues.map((q) => (q.id === id ? { ...q, active: !q.active } : q))
    }));
  };

  return (
    <div className="space-y-5">
      {/* Barra superior de configuração global do número único */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900">
            Filas e Regras de Roteamento
          </h2>
          <p className="text-xs text-slate-500">
            Todos os atendentes operam no mesmo número de WhatsApp com distribuição automática por departamento, carga ou palavras-chave da IA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-600 whitespace-nowrap">
              WhatsApp Principal:
            </label>
            <input
              type="text"
              value={whatsappDeskState.whatsappMainNumber}
              onChange={(e) =>
                updateWhatsAppDeskState((prev) => ({
                  ...prev,
                  whatsappMainNumber: e.target.value
                }))
              }
              placeholder="(11) 99999-9999"
              className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e] w-44 tabular-nums"
            />
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="px-3.5 py-2 bg-[#53383e] hover:bg-[#3f292e] text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nova Fila
          </button>
        </div>
      </div>

      {/* Formulário inline de criação/edição */}
      {isFormOpen && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-slate-300 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingId ? 'Editar Fila de Atendimento' : 'Criar Nova Fila de Atendimento'}
            </h3>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Nome da Fila *</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Ex.: Pós-Venda & Garantias"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                required
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Departamento</label>
              <input
                type="text"
                value={form.department}
                onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
                placeholder="Ex.: Assistência Técnica"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Regra de Distribuição</label>
              <select
                value={form.distributionRule}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    distributionRule: e.target.value as QueueDistributionRule
                  }))
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
              >
                {Object.entries(DISTRIBUTION_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 space-y-1">
              <label className="block text-xs font-medium text-slate-700">
                Palavras-chave de roteamento (separadas por vírgula)
              </label>
              <input
                type="text"
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="orçamento, preço, visita, garantia, vazamento, pix..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Início Expediente</label>
                <input
                  type="time"
                  value={form.businessHoursStart}
                  onChange={(e) => setForm((p) => ({ ...p, businessHoursStart: e.target.value }))}
                  className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">Fim Expediente</label>
                <input
                  type="time"
                  value={form.businessHoursEnd}
                  onChange={(e) => setForm((p) => ({ ...p, businessHoursEnd: e.target.value }))}
                  className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700">
              Descrição para a IA compreender quando encaminhar para esta fila
            </label>
            <input
              type="text"
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Descreva o escopo de atendimento desta fila..."
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Mensagem de Entrada na Fila</label>
              <textarea
                rows={2}
                value={form.greetingMessage}
                onChange={(e) => setForm((p) => ({ ...p, greetingMessage: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-700">Mensagem Fora do Horário</label>
              <textarea
                rows={2}
                value={form.awayMessage}
                onChange={(e) => setForm((p) => ({ ...p, awayMessage: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#53383e]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                Atendentes Vinculados ({form.assignedEmployeeIds.length})
              </label>
              {employees.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Cadastre funcionários no módulo Funcionários para atribuir atendentes às filas.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {employees.map((emp) => {
                    const selected = form.assignedEmployeeIds.includes(emp.id);
                    return (
                      <button
                        key={emp.id}
                        type="button"
                        onClick={() => toggleEmployee(emp.id)}
                        className={`px-2.5 py-1.5 text-xs rounded-md border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#53383e] text-white border-[#53383e]'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {emp.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">Cor de Identificação</label>
              <div className="flex items-center gap-2">
                {QUEUE_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, color }))}
                    className={`w-6 h-6 rounded-md cursor-pointer transition-transform ${
                      form.color === color ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : ''
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`Cor ${color}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-[#53383e] hover:bg-[#3f292e] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Salvar Fila
            </button>
          </div>
        </form>
      )}

      {/* Lista de filas em grade limpa */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {whatsappDeskState.queues.map((queue) => {
          const openCount = whatsappDeskState.conversations.filter(
            (c) => c.queueId === queue.id && c.status !== 'resolvido'
          ).length;
          const assignedNames = employees
            .filter((e) => queue.assignedEmployeeIds.includes(e.id))
            .map((e) => e.name);

          return (
            <div
              key={queue.id}
              className={`bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-4 ${
                !queue.active ? 'opacity-60' : ''
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: queue.color }}
                    />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 truncate">{queue.name}</h3>
                      <div className="text-xs text-slate-500">
                        {queue.department} · <span className="tabular-nums">{openCount}</span> abertas
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(queue)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                      title="Editar fila"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {whatsappDeskState.queues.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDelete(queue.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                        title="Excluir fila"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {queue.description && (
                  <p className="text-xs text-slate-600 leading-relaxed">{queue.description}</p>
                )}

                <div className="space-y-1 text-xs text-slate-500 pt-1">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span className="tabular-nums">
                      Expediente: {queue.businessHoursStart} às {queue.businessHoursEnd}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    <span className="truncate">
                      {assignedNames.length > 0
                        ? assignedNames.join(', ')
                        : 'Todos os atendentes disponíveis'}
                    </span>
                  </div>
                </div>

                {queue.keywords.length > 0 && (
                  <div className="text-[11px] text-slate-500 pt-1">
                    <span className="font-medium text-slate-700">Palavras-chave: </span>
                    {queue.keywords.join(' · ')}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500 truncate">{DISTRIBUTION_LABELS[queue.distributionRule]}</span>
                <button
                  type="button"
                  onClick={() => toggleActive(queue.id)}
                  className={`font-medium cursor-pointer ${
                    queue.active ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                >
                  {queue.active ? 'Ativa' : 'Pausada'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
