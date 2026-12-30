import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  inline?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

const TRANSIENT_UI_CACHE_KEYS = [
  'gestaopro_active_tab',
  'gestaopro_role_v2',
  'gestaopro_sidebar_collapsed_cats',
  'gestaopro_sidebar_collapsed',
  'firegestao_modulos_overrides_v1',
  'firegestao_modulos_file_sig_v1',
  'gestaopro_selected_month_v2'
];

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message ? String(error.message) : ''
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[FIRE GESTÃO] Erro capturado pela camada de proteção:', error, info?.componentStack);
  }

  private handleReload = () => {
    if (this.props.inline) {
      this.setState({ hasError: false, errorMessage: '' });
      return;
    }
    window.location.reload();
  };

  private handleSafeResetAndReload = () => {
    try {
      TRANSIENT_UI_CACHE_KEYS.forEach(k => localStorage.removeItem(k));
    } catch {}
    try {
      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          className={`${
            this.props.inline ? 'min-h-[60vh] rounded-2xl' : 'min-h-screen'
          } w-full bg-[#FFFBF2] flex items-center justify-center p-6 font-sans text-[#1C1917]`}
        >
          <div className="max-w-md w-full bg-white rounded-2xl border border-orange-200 shadow-lg p-7 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-orange-50 border border-orange-200 text-orange-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-extrabold text-[#1C1917]">
                Ocorreu uma instabilidade inesperada
              </h1>
              <p className="text-sm text-[#57534E] leading-relaxed">
                O sistema protegeu sua sessão automaticamente. Recarregue para continuar de onde parou.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleReload}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#C2410C] via-[#EA580C] to-[#F59E0B] hover:from-[#9A3412] hover:via-[#C2410C] hover:to-[#D97706] text-white font-bold text-sm shadow-md transition-all cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Recarregar Sistema</span>
              </button>
              <button
                type="button"
                onClick={this.handleSafeResetAndReload}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#9A3412] border border-orange-200 font-semibold text-xs transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Limpar cache e reiniciar</span>
              </button>
            </div>
            {this.state.errorMessage && (
              <details className="pt-2 text-left">
                <summary className="text-[11px] text-[#78716C] cursor-pointer hover:text-[#1C1917] select-none text-center">
                  Detalhes técnicos
                </summary>
                <p className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-600 break-words">
                  {this.state.errorMessage}
                </p>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
