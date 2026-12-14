import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useLocation } from 'react-router-dom';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
  portal?: boolean;
  mobileSheet?: boolean;
}

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-xl',
  portal = false,
  mobileSheet = false,
}: ModalProps) {
  const { pathname } = useLocation();
  const storefrontModalClass = pathname.startsWith('/admin')
    ? 'border-[#E3D8C6] bg-[#FAF7F2]'
    : 'storefront-modal border-[#D5C5AA] bg-[#FCFBF8]';

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const content = (
    <AnimatePresence>
      {isOpen ? (
        <div className={`fixed inset-0 z-50 flex justify-center ${mobileSheet ? 'items-end p-0 sm:items-center sm:p-4' : 'items-center p-4'}`}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-charcoal-950/50 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className={`relative z-10 w-full min-w-0 ${mobileSheet ? 'max-h-[94dvh] rounded-t-2xl rounded-b-none p-0 sm:max-h-[90vh] sm:rounded-2xl sm:p-6' : 'max-h-[90vh] rounded-2xl p-6'} ${maxWidthClass} overflow-y-auto shadow-elevated ${storefrontModalClass}`}
            role="dialog"
            aria-modal="true"
            aria-label={title}
          >
            <div className={`flex items-start justify-between gap-4 border-b border-[#E3D8C6] pb-4 ${mobileSheet ? 'px-4 pt-4 sm:px-0 sm:pt-0' : ''}`}>
              <div>
                <h2 className="font-display text-2xl font-semibold text-charcoal-950">{title}</h2>
                {subtitle ? <p className="mt-1 text-xs text-charcoal-500">{subtitle}</p> : null}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full p-2 text-charcoal-500 transition hover:bg-ivory-200 hover:text-charcoal-950"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className={`pt-5 ${mobileSheet ? 'px-4 pb-4 sm:px-0 sm:pb-0' : ''}`}>{children}</div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
  return portal && typeof document !== 'undefined'
    ? createPortal(content, document.body)
    : content;
}
