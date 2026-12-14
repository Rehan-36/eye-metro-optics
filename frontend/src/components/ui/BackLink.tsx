import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

interface BackLinkProps {
  to: string;
  label?: string;
  className?: string;
}

export function BackLink({ to, label = 'Back', className }: BackLinkProps) {
  return (
    <Link
      aria-label={label}
      className={cn(
        'inline-flex min-h-9 max-w-full items-center gap-2 rounded-full border border-[#E5D9C5] bg-[#FCFBF8] px-3 py-2 text-sm font-semibold text-[#1A1714] transition hover:border-[#C8A96E] hover:bg-[#F6F1E7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A5B13] focus-visible:ring-offset-2',
        className,
      )}
      to={to}
    >
      <ArrowLeft aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}
