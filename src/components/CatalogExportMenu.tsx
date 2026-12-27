import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText, Table } from 'lucide-react';
import { CatalogExportFormat } from '../utils/catalogExportGenerators';

interface CatalogExportMenuProps {
  label?: string;
  count: number;
  entityName: string;
  onExport: (format: CatalogExportFormat) => void | Promise<void>;
  variant?: 'light' | 'dark';
  align?: 'left' | 'right';
}

export const CatalogExportMenu: React.FC<CatalogExportMenuProps> = ({
  label = 'Exportar',
  count,
  entityName,
  onExport,
  variant = 'light',
  align = 'right'
}) => {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState<CatalogExportFormat | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const handleSelect = async (format: CatalogExportFormat) => {
    setOpen(false);
    if (count === 0) return;
    setExporting(format);
    try {
      await onExport(format);
    } finally {
      setExporting(null);
    }
  };

  const buttonClasses =
    variant === 'dark'
      ? 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 rounded-lg transition-colors shadow-xs cursor-pointer disabled:opacity-50'
      : 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#363739] bg-white border border-[#d8d8d8] rounded-lg hover:bg-[#f4f5f6] transition-colors shadow-2xs cursor-pointer disabled:opacity-50';

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        disabled={count === 0 || exporting !== null}
        onClick={() => setOpen(prev => !prev)}
        className={buttonClasses}
        title={
          count === 0
            ? `Nenhum registro de ${entityName.toLowerCase()} para exportar`
            : `Exportar ${count} registro(s) de ${entityName} em PDF, Excel ou CSV`
        }
      >
        <Download className={`w-3.5 h-3.5 ${variant === 'dark' ? 'text-emerald-300' : 'text-[#53383e]'}`} />
        <span>{exporting ? `Exportando ${exporting.toUpperCase()}...` : label}</span>
        <span
          className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
            variant === 'dark'
              ? 'bg-white/20 text-white'
              : 'bg-slate-100 text-slate-600'
          }`}
        >
          {count}
        </span>
        <ChevronDown className="w-3.5 h-3.5 opacity-70" />
      </button>

      {open && (
        <div
          className={`absolute z-40 mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 text-slate-800 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="px-3 py-1.5 border-b border-slate-100">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Exportar {entityName} ({count})
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSelect('pdf')}
            className="w-full px-3 py-2 text-left text-xs hover:bg-rose-50 flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <div className="p-1.5 rounded-lg bg-rose-100 text-rose-700 shrink-0">
              <FileText className="w-3.5 h-3.5" />
            </div>
            <div>
              <div className="font-semibold text-slate-900">Exportar PDF (.pdf)</div>
              <div className="text-[10px] text-slate-500">Relatório formatado para impressão</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleSelect('xlsx')}
            className="w-full px-3 py-2 text-left text-xs hover:bg-emerald-50 flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
              <FileSpreadsheet className="w-3.5 h-3.5" />
            </div>
            <div>
              <div className="font-semibold text-slate-900">Exportar Excel (.xlsx)</div>
              <div className="text-[10px] text-slate-500">Planilha pronta para edição e backup</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleSelect('csv')}
            className="w-full px-3 py-2 text-left text-xs hover:bg-blue-50 flex items-center gap-2.5 transition-colors cursor-pointer"
          >
            <div className="p-1.5 rounded-lg bg-blue-100 text-blue-700 shrink-0">
              <Table className="w-3.5 h-3.5" />
            </div>
            <div>
              <div className="font-semibold text-slate-900">Exportar CSV (.csv)</div>
              <div className="text-[10px] text-slate-500">Compatível com reimportação</div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
};
