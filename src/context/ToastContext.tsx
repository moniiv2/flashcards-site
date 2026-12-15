import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

export type ToastVariant = 'default' | 'success' | 'warn';

interface ToastState {
  message: string;
  variant: ToastVariant;
  visible: boolean;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toast, setToast] = useState<ToastState>({
    message: '',
    variant: 'default',
    visible: false
  });
  const timerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, variant: ToastVariant = 'default') => {
    setToast({ message, variant, visible: true });
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 2800);
  }, []);

  const variantClass = toast.variant !== 'default' ? ` toast--${toast.variant}` : '';

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        className={`toast${variantClass}${toast.visible ? ' is-visible' : ''}`}
        role="status"
        aria-live="polite"
      >
        {toast.message}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
