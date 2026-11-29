import React from 'react';
import { AlertTriangle, Loader2, RefreshCw, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

/**
 * Exibe feedback limpo apenas quando há erro HTTP real na API REST
 * ou durante o carregamento inicial de uma tela sem dados ainda.
 */
export const ApiFeedbackBanner: React.FC = () => {
  const { apiLoading, apiError, clearApiError, refreshActiveModule } = useApp();

  if (!apiError && !apiLoading) {
    return null;
  }

  return (
    <div className="no-print mb-4 space-y-2">
      {apiError && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs shadow-2xs"
        >
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <p className="font-semibold text-rose-900 leading-snug">
                {apiError.message}
              </p>
              {apiError.endpoint && (
                <p className="text-[11px] text-rose-700/90 mt-0.5 font-mono truncate">
                  {apiError.method ? `${apiError.method} ` : ''}
                  {apiError.endpoint}
                  {apiError.status ? ` · HTTP ${apiError.status}` : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => void refreshActiveModule()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-900 bg-white hover:bg-rose-100 border border-rose-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>Tentar novamente</span>
            </button>
            <button
              type="button"
              onClick={clearApiError}
              aria-label="Fechar alerta"
              className="p-1.5 text-rose-600 hover:text-rose-900 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {apiLoading && !apiError && (
        <div
          aria-live="polite"
          className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs shadow-2xs"
        >
          <Loader2 className="w-4 h-4 text-[#53383e] animate-spin shrink-0" />
          <span className="font-medium">Carregando dados atualizados do servidor...</span>
        </div>
      )}
    </div>
  );
};
