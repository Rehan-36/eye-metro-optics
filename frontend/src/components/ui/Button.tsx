import React from 'react';
import { cn } from '@/lib/utils';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-charcoal-900 text-ivory-50 hover:bg-charcoal-800 focus-visible:ring-charcoal-900 shadow-sm',
  secondary:
    'bg-bronze-600 text-ivory-50 hover:bg-bronze-700 focus-visible:ring-bronze-600 shadow-sm',
  outline:
    'border border-charcoal-900/20 bg-transparent text-charcoal-900 hover:border-charcoal-900 hover:bg-ivory-200/60 focus-visible:ring-charcoal-900',
  ghost: 'bg-transparent text-charcoal-700 hover:bg-ivory-200/80 hover:text-charcoal-950',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-xs tracking-wide',
  md: 'h-11 px-5 text-sm',
  lg: 'h-12 px-7 text-sm tracking-wide',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', fullWidth = false, type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
          variantClasses[variant],
          sizeClasses[size],
          fullWidth && 'w-full',
          className,
        )}
        {...props}
      />
    );
  },
);

Button.displayName = 'Button';
