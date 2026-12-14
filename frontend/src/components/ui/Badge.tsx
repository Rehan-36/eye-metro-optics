import React from 'react';
import { cn } from '@/lib/utils';

type BadgeTone = 'neutral' | 'bronze' | 'sage' | 'muted' | 'danger';

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'bg-ivory-200 text-charcoal-800 border-ivory-300',
  bronze: 'bg-bronze-100 text-bronze-700 border-bronze-500/20',
  sage: 'bg-sage-100 text-sage-700 border-sage-600/20',
  muted: 'bg-charcoal-900/5 text-charcoal-700 border-charcoal-900/10',
  danger: 'bg-red-50 text-red-700 border-red-200',
};

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide',
        toneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
