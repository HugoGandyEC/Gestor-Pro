import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface OSCollapsibleSectionProps {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  iconBgClassName?: string;
  badge?: React.ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  accentBorderClassName?: string;
  children: React.ReactNode;
}

export const OSCollapsibleSection: React.FC<OSCollapsibleSectionProps> = ({
  title,
  subtitle,
  icon,
  iconBgClassName = 'bg-[#53383e]/10 text-[#53383e]',
  badge,
  isOpen,
  onToggle,
  accentBorderClassName = 'border-slate-200',
  children
}) => {
  return (
    <div
      className={`rounded-2xl border bg-slate-50/75 transition-colors ${accentBorderClassName}`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
          isOpen
            ? 'rounded-t-2xl bg-white border-b border-slate-200/80'
            : 'rounded-2xl bg-white/80 hover:bg-white'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${iconBgClassName}`}
          >
            {icon}
          </div>
          <div className="min-w-0">
            <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
              {title}
            </h4>
            {subtitle && (
              <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {badge}
          <span
            className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
              isOpen
                ? 'bg-[#53383e] border-[#53383e] text-white'
                : 'bg-slate-50 border-slate-200 text-slate-500'
            }`}
          >
            {isOpen ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </div>
      </button>

      {isOpen && <div className="p-4 space-y-3.5">{children}</div>}
    </div>
  );
};
