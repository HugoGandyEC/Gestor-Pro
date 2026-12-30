import React from 'react';
import { Clock, Sparkles } from 'lucide-react';

export const AiSettingsTab: React.FC = () => {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Inteligência Artificial (IA)</h2>
            <p className="text-xs text-slate-500">
              Recursos de assistente inteligente e automações serão disponibilizados em breve.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-800 text-xs font-bold rounded-lg border border-amber-200 self-start sm:self-center">
          <Clock className="w-3.5 h-3.5" />
          Em breve será adicionado
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50/70 p-4 rounded-xl border border-dashed border-slate-300">
        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">
            Assistente Virtual / IA
          </label>
          <input
            type="text"
            disabled
            value=""
            placeholder="Em breve será adicionado"
            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white/70 text-slate-400 cursor-not-allowed"
          />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">
            Diagnóstico Inteligente e Respostas Automáticas
          </label>
          <input
            type="text"
            disabled
            value=""
            placeholder="Em breve será adicionado"
            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white/70 text-slate-400 cursor-not-allowed"
          />
        </div>
      </div>
    </div>
  );
};
