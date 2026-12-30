import React from 'react';
import { Clock, MessageSquare, Sparkles } from 'lucide-react';

export const WhatsAppDeskView: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                Atendimento WhatsApp &amp; Inteligência Artificial
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Módulo de central WhatsApp e recursos de IA em preparação para futuras atualizações.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold self-start sm:self-center">
            <Clock className="w-3.5 h-3.5" />
            Em breve será adicionado
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-slate-500" />
                <span className="text-xs font-bold text-slate-800">Central de Atendimento WhatsApp</span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                Em breve
              </span>
            </div>
            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Número WhatsApp Principal
                </label>
                <input
                  type="text"
                  disabled
                  value=""
                  placeholder="Em breve será adicionado"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white/70 text-slate-400 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Filas e Roteamento de Conversas
                </label>
                <input
                  type="text"
                  disabled
                  value=""
                  placeholder="Em breve será adicionado"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white/70 text-slate-400 cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-slate-500" />
                <span className="text-xs font-bold text-slate-800">Assistente de Inteligência Artificial (IA)</span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                Em breve
              </span>
            </div>
            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Assistente de Respostas &amp; Diagnóstico
                </label>
                <input
                  type="text"
                  disabled
                  value=""
                  placeholder="Em breve será adicionado"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white/70 text-slate-400 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Automações e Transcrição Inteligente
                </label>
                <input
                  type="text"
                  disabled
                  value=""
                  placeholder="Em breve será adicionado"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white/70 text-slate-400 cursor-not-allowed"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
