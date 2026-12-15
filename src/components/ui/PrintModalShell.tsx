import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';

export function triggerPrintWithTitle(suggestedFilename: string) {
  if (typeof window === 'undefined') return;
  const previousTitle = document.title;
  const safeTitle = suggestedFilename
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .trim();

  if (safeTitle) {
    document.title = safeTitle;
  }

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    document.title = previousTitle;
    window.removeEventListener('afterprint', restore);
  };

  window.addEventListener('afterprint', restore);
  setTimeout(() => {
    window.print();
    setTimeout(restore, 1500);
  }, 40);
}

interface PrintModalShellProps {
  open: boolean;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export const PrintModalShell: React.FC<PrintModalShellProps> = ({
  open,
  onClose,
  maxWidthClass = 'max-w-3xl',
  children,
}) => {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    document.body.classList.add('has-print-portal');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.classList.remove('has-print-portal');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={onClose}
      className="print-portal-root fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0 print:block"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl ${maxWidthClass} w-full p-5 sm:p-6 shadow-2xl space-y-5 my-4 sm:my-8 print:border-none print:shadow-none print:p-0 print:my-0 print:max-w-none print:bg-white print:rounded-none`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};
