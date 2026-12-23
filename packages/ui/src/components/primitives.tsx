import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_CLASSES: Record<BadgeTone, { badge: string; dot: string }> = {
  success: {
    badge: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
    dot: 'bg-[#15803D]',
  },
  warning: {
    badge: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    dot: 'bg-[#B45309]',
  },
  danger: {
    badge: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    dot: 'bg-[#B91C1C]',
  },
  info: {
    badge: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    dot: 'bg-[#1D4ED8]',
  },
  neutral: {
    badge: 'bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]',
    dot: 'bg-[#6B7280]',
  },
};

export interface StatusBadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

export function StatusBadge({ tone = 'neutral', children, className }: StatusBadgeProps) {
  const styles = TONE_CLASSES[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[2px] border px-1.5 py-0.5 text-[11px] font-medium leading-tight',
        styles.badge,
        className,
      )}
    >
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', styles.dot)} />
      {children}
    </span>
  );
}

export interface PanelProps {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: PanelProps) {
  return (
    <section className={cn('rounded-[4px] border border-[#DEE2E6] bg-white', className)}>
      {(Boolean(title) || Boolean(actions)) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DEE2E6] px-4 py-3">
          <div>
            {title && <h2 className="text-[14px] font-semibold text-[#111827]">{title}</h2>}
            {description && <p className="mt-0.5 text-[12px] text-[#6B7280]">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

export interface KpiItem {
  label: string;
  value: string | number;
  sublabel?: string;
  tone?: BadgeTone;
}

export function KpiStrip({ items, className }: { items: KpiItem[]; className?: string }) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 divide-y divide-[#DEE2E6] rounded-[4px] border border-[#DEE2E6] bg-white md:grid-cols-4 md:divide-x md:divide-y-0',
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
            {item.label}
          </p>
          <p className="mt-1 font-mono text-[22px] font-semibold leading-none tabular-nums text-[#111827]">
            {item.value}
          </p>
          {item.sublabel && <p className="mt-1 text-[12px] text-[#4B5563]">{item.sublabel}</p>}
        </div>
      ))}
    </div>
  );
}
