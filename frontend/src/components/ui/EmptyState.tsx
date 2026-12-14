import React from 'react';
import { Button } from './Button';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ icon, title, description, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-ivory-300 bg-white px-6 py-14 text-center shadow-subtle">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-ivory-200 text-charcoal-700">
        {icon}
      </div>
      <h3 className="font-display text-2xl font-semibold text-charcoal-950">{title}</h3>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-charcoal-500">{description}</p>
      {actionLabel && onAction ? (
        <div className="mt-6">
          <Button variant="outline" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
