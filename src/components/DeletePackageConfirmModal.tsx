import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getSoldPackageServicesUsed,
} from '../data/salonStore';
import { SoldPackage } from '../types/salon';

interface DeletePackageConfirmModalProps {
  soldPackage: SoldPackage | null;
  onClose: () => void;
  onConfirmDelete: (soldPackageId: string) => Promise<void>;
}

function formatDeleteError(err: unknown): string {
  if (!(err instanceof Error)) {
    return 'Unable to delete package. Please retry.';
  }
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error) {
      return `Database error: ${parsed.error}`;
    }
  } catch {
    // Plain error message
  }
  return err.message;
}

export const DeletePackageConfirmModal: React.FC<DeletePackageConfirmModalProps> = ({
  soldPackage,
  onClose,
  onConfirmDelete,
}) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState('');

  if (!soldPackage) return null;

  const used = getSoldPackageServicesUsed(soldPackage);
  const balance = soldPackage.serviceValue - used;

  const handleDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    setError('');
    try {
      await onConfirmDelete(soldPackage.id);
      onClose();
    } catch (err) {
      setError(formatDeleteError(err));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-package-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-red-50 text-red-600 shrink-0">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </span>
            <h2
              id="delete-package-title"
              className="font-display text-base font-semibold text-slate-900"
            >
              Delete Package Record
            </h2>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <p className="text-sm text-slate-700">
            Are you sure you want to permanently delete this package and all its recorded service visits? This action cannot be undone.
          </p>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Customer</span>
              <span className="font-medium text-slate-900">{soldPackage.customerName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Receipt · Mobile</span>
              <span className="font-mono tabular-nums text-slate-700">
                {soldPackage.receiptNo} · {soldPackage.customerMobileNo}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Package</span>
              <span className="tabular-nums text-slate-800">
                {formatPackagePayGetLabel(soldPackage.packageValue, soldPackage.serviceValue)} ({formatDateShort(soldPackage.assignedAt)})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Balance</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {formatCurrency(balance)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            disabled={isDeleting}
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={handleDelete}
            className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isDeleting ? 'Deleting...' : 'Delete Package'}
          </button>
        </div>
      </div>
    </div>
  );
};
