import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useNexora } from '../context/NexoraContext';

export const ConfirmDialog: React.FC = () => {
  const { confirmRequest, closeConfirm, pushToast } = useNexora();
  const [busy, setBusy] = useState(false);

  if (!confirmRequest) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await confirmRequest.onConfirm();
      closeConfirm();
    } catch (err) {
      console.error('Confirmation action failed:', err);
      pushToast('Action could not be completed. Please retry.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-lg border border-neutral-200 dark:border-[#262C3C] bg-white dark:bg-[#12151C] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 ${
                confirmRequest.destructive ? 'text-red-500' : 'text-[var(--accent)]'
              }`}
            />
            <h3 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
              {confirmRequest.title}
            </h3>
          </div>
          <button
            onClick={closeConfirm}
            disabled={busy}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close confirmation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
          {confirmRequest.description}
        </p>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={closeConfirm}
            disabled={busy}
            className="px-4 py-2 text-xs font-medium rounded-md border border-neutral-300 dark:border-[#2B3140] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-[#1A1F2C] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className={`px-4 py-2 text-xs font-medium rounded-md text-white transition-colors cursor-pointer disabled:opacity-60 ${
              confirmRequest.destructive
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)]'
            }`}
          >
            {busy ? 'Working...' : confirmRequest.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
};
