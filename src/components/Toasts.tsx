import React from 'react';
import { Check, AlertTriangle, Sparkles, Undo2 } from 'lucide-react';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: number;
  msg: string;
  type: string;
  action?: ToastAction;
}

interface ToastsProps {
  toasts: ToastMessage[];
  removeToast?: (id: number) => void;
}

interface ToastItemProps {
  t: ToastMessage;
  removeToast?: (id: number) => void;
}

export const Toasts = ({ toasts, removeToast }: ToastsProps) => {
  if (toasts.length === 0) return null;
  return (
    <div className="absolute top-[calc(64px+env(safe-area-inset-top))] left-6 right-6 z-[300] space-y-2 pointer-events-none flex flex-col items-center">
      {toasts.map(t => (
        <ToastItem key={t.id} t={t} removeToast={removeToast} />
      ))}
    </div>
  );
};

const ToastItem: React.FC<ToastItemProps> = ({ t, removeToast }) => {
  const [actionDone, setActionDone] = React.useState(false);

  return (
    <div className="wt-toast-enter px-4 py-3 rounded-panel apple-glass-toast flex items-center gap-3 text-xs font-semibold pointer-events-auto text-[var(--t1)]">
      <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${t.type === 'success' ? 'bg-[var(--green-bg)] text-[var(--green)]' : t.type === 'error' ? 'bg-[var(--danger-bg)] text-[var(--danger)]' : 'bg-[var(--b)] text-[var(--t2)]'}`}>
        {t.type === 'success' ? <Check size={12} strokeWidth={2.5} /> : t.type === 'error' ? <AlertTriangle size={12} strokeWidth={2.5} /> : <Sparkles size={12} strokeWidth={2.5} />}
      </div>
      <span className="flex-1 leading-snug">{t.msg}</span>
      {t.action && !actionDone && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setActionDone(true);
            t.action?.onClick();
            if (removeToast) {
              setTimeout(() => removeToast(t.id), 250);
            }
          }}
          className="px-2.5 py-1 flex items-center gap-1.5 bg-[var(--b)]/70 text-[var(--t1)] rounded-full hover:bg-[var(--b)] active:scale-95 transition-[background-color,transform] text-xs font-bold shrink-0"
        >
          <Undo2 size={12} strokeWidth={2.5} />
          {t.action.label}
        </button>
      )}
    </div>
  );
};
