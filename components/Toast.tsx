import React, { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from 'react';
import { CheckCircle, XCircle, AlertCircle, Info, X } from 'lucide-react';
import { useTranslation } from '../utils/i18n';

type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType, duration?: number) => void;
  showConfirm: (message: string, onConfirm: () => void, onCancel?: () => void, options?: ConfirmOptions) => void;
  showConfirmWithOption: (message: string, optionLabel: string, onConfirm: (optionChecked: boolean) => void, onCancel?: () => void, options?: ConfirmOptions) => void;
}

export type ConfirmVariant = 'default' | 'danger' | 'warning';

export interface ConfirmOptions {
  /** 明确的动词文案，避免「放弃未保存」和「删除」共用同一个「确定」 */
  confirmLabel?: string;
  variant?: ConfirmVariant;
  title?: string;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

const ToastIcon: React.FC<{ type: ToastType }> = ({ type }) => {
  const iconClass = 'w-5 h-5';
  switch (type) {
    case 'success':
      return <CheckCircle className={`${iconClass} text-emerald-700`} />;
    case 'error':
      return <XCircle className={`${iconClass} text-rose-600`} />;
    case 'warning':
      return <AlertCircle className={`${iconClass} text-amber-500`} />;
    case 'info':
    default:
      return <Info className={`${iconClass} text-blue-600`} />;
  }
};

const ToastItem: React.FC<{
  toast: ToastMessage;
  onClose: (id: string) => void;
}> = ({ toast, onClose }) => {
  const { t } = useTranslation();
  const bgColors = {
    success: 'bg-emerald-50 border-emerald-200',
    error: 'bg-rose-50 border-rose-200',
    warning: 'bg-amber-50 border-amber-200',
    info: 'bg-blue-50 border-blue-200'
  };

  return (
    <div
      className={`flex items-center gap-3 px-4 py-3 rounded-lg border shadow-lg animate-in slide-in-from-right-full ${bgColors[toast.type]}`}
      role="alert"
    >
      <ToastIcon type={toast.type} />
      <span className="text-sm text-slate-700 flex-1">{toast.message}</span>
      <button type="button"
        onClick={() => onClose(toast.id)}
        className="text-slate-500 hover:text-slate-700 transition-colors"
        aria-label={t('closeNotification')}
      >
        <X size={16} />
      </button>
    </div>
  );
};

interface ConfirmState {
  isOpen: boolean;
  message: string;
  onConfirm: (optionChecked?: boolean) => void;
  onCancel?: () => void;
  optionLabel?: string;
  confirmLabel?: string;
  variant?: ConfirmVariant;
  title?: string;
}

const CONFIRM_BUTTON_STYLES: Record<ConfirmVariant, string> = {
  default: 'bg-indigo-600 hover:bg-indigo-700',
  warning: 'bg-amber-700 hover:bg-amber-800',
  danger: 'bg-rose-600 hover:bg-rose-700'
};

const ConfirmDialog: React.FC<ConfirmState & { onClose: () => void }> = ({
  isOpen,
  message,
  onConfirm,
  onCancel,
  onClose,
  optionLabel,
  confirmLabel,
  variant = 'default',
  title
}) => {
  const [optionChecked, setOptionChecked] = useState(false);
  const { t } = useTranslation();
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setOptionChecked(false);
    }
  }, [isOpen, message]);

  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    confirmButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel?.();
        onClose();
        return;
      }
      if (event.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusable = Array.from(
          dialog.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((element) => element.getAttribute('aria-hidden') !== 'true');
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (!active || active === first || !dialog.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialog.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onCancel, onClose]);

  if (!isOpen) return null;

  const handleConfirm = () => {
    if (optionLabel) {
      onConfirm(optionChecked);
    } else {
      onConfirm();
    }
    setOptionChecked(false);
    onClose();
  };

  const handleCancel = () => {
    onCancel?.();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center">
      <div 
        className="absolute inset-0 bg-black/30 backdrop-blur-sm"
        onClick={handleCancel}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
        className="relative bg-white rounded-xl shadow-2xl p-6 max-w-sm w-full mx-4 animate-in zoom-in-95 duration-200"
      >
        <div className="flex items-start gap-3 mb-4">
          <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
            variant === 'danger' ? 'bg-rose-100' : variant === 'warning' ? 'bg-amber-100' : 'bg-indigo-100'
          }`}>
            <AlertCircle
              className={`w-5 h-5 ${
                variant === 'danger' ? 'text-rose-600' : variant === 'warning' ? 'text-amber-700' : 'text-indigo-600'
              }`}
            />
          </div>
          <div className="min-w-0">
            <p id="confirm-dialog-title" className="text-sm font-semibold text-slate-800">
              {title || t('confirm')}
            </p>
            <p id="confirm-dialog-message" className="text-sm text-slate-600 mt-1">{message}</p>
          </div>
        </div>
        
        {optionLabel && (
          <label className="flex items-center gap-2 mb-4 px-1 cursor-pointer">
            <input
              type="checkbox"
              checked={optionChecked}
              onChange={(e) => setOptionChecked(e.target.checked)}
              className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500"
            />
            <span className="text-xs text-slate-600">{optionLabel}</span>
          </label>
        )}
        
        <div className="flex justify-end gap-2">
          <button type="button"
            onClick={handleCancel}
            className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
          >
            {t('cancel')}
          </button>
          <button type="button"
            ref={confirmButtonRef}
            onClick={handleConfirm}
            className={`px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors ${CONFIRM_BUTTON_STYLES[variant]}`}
          >
            {confirmLabel || t('confirm')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState>({
    isOpen: false,
    message: '',
    onConfirm: () => {}
  });

  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const showToast = useCallback((message: string, type: ToastType = 'info', duration: number = 3000) => {
    const id = Date.now().toString() + Math.random().toString(36).slice(2);
    setToasts(prev => [...prev, { id, type, message, duration }]);

    if (duration > 0) {
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts(prev => prev.filter(t => t.id !== id));
      }, duration);
      timersRef.current.set(id, timer);
    }
  }, []);

  const removeToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showConfirm = useCallback((message: string, onConfirm: () => void, onCancel?: () => void, options?: ConfirmOptions) => {
    setConfirmState({
      isOpen: true,
      message,
      onConfirm,
      onCancel,
      confirmLabel: options?.confirmLabel,
      variant: options?.variant,
      title: options?.title
    });
  }, []);

  const showConfirmWithOption = useCallback((message: string, optionLabel: string, onConfirm: (optionChecked: boolean) => void, onCancel?: () => void, options?: ConfirmOptions) => {
    setConfirmState({
      isOpen: true,
      message,
      onConfirm: (checked) => onConfirm(Boolean(checked)),
      onCancel,
      optionLabel,
      confirmLabel: options?.confirmLabel,
      variant: options?.variant,
      title: options?.title
    });
  }, []);

  const closeConfirm = useCallback(() => {
    setConfirmState(prev => ({ ...prev, isOpen: false }));
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, showConfirm, showConfirmWithOption }}>
      {children}
      
      <div
        className="fixed top-4 right-4 z-[90] flex flex-col gap-2 max-w-sm"
        role="status"
        aria-live="polite"
      >
        {toasts.map(toast => (
          <ToastItem key={toast.id} toast={toast} onClose={removeToast} />
        ))}
      </div>

      <ConfirmDialog
        {...confirmState}
        onClose={closeConfirm}
      />
    </ToastContext.Provider>
  );
};
