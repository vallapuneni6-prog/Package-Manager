import React, { useState } from 'react';
import { Check, MessageCircle, X } from 'lucide-react';
import { formatDateShort } from '../data/salonStore';
import {
  buildWhatsAppChatUrl,
  copyInvoiceImageOnly,
  shareInvoiceImageOnWhatsApp,
  ThermalInvoiceData,
} from '../utils/thermalInvoicePdf';
import { ThermalInvoiceCard } from './ThermalInvoiceCard';

interface SavedInvoiceModalProps {
  invoice: (ThermalInvoiceData & { savedAt?: string; recordedBy?: string }) | null;
  onClose: () => void;
}

export const SavedInvoiceModal: React.FC<SavedInvoiceModalProps> = ({
  invoice,
  onClose,
}) => {
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [isSharing, setIsSharing] = useState(false);

  if (!invoice) return null;

  const isMobileDevice =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const canNativeFileShare =
    isMobileDevice &&
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function';

  const waUrl = buildWhatsAppChatUrl(invoice.customerMobileNo);

  const handleDesktopWhatsAppClick = () => {
    setShareNote('Copying invoice image & opening WhatsApp chat…');
    void copyInvoiceImageOnly(invoice).then((status) => {
      if (status === 'copied') {
        setShareNote(
          'Invoice image copied & WhatsApp chat opened. Paste (Ctrl+V) in the chat to send the image.'
        );
      } else if (status === 'downloaded') {
        setShareNote(
          'Invoice image saved & WhatsApp chat opened. Attach the saved PNG image in the chat to send it.'
        );
      } else {
        setShareNote('Unable to prepare invoice image. Please try again.');
      }
    });
  };

  const handleMobileShareClick = async () => {
    if (isSharing) return;
    setIsSharing(true);
    try {
      const result = await shareInvoiceImageOnWhatsApp(invoice);
      setShareNote(result.message);
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="saved-invoice-modal-title"
    >
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <h2
              id="saved-invoice-modal-title"
              className="font-display text-base font-semibold text-slate-900 truncate"
            >
              Saved Visit Invoice
            </h2>
            <p className="text-xs font-mono text-slate-500 mt-0.5 truncate">
              {invoice.receiptNo} · {formatDateShort(`${invoice.date}T12:00:00`)}
              {invoice.recordedBy ? ` · ${invoice.recordedBy}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 flex flex-col items-center bg-slate-50">
          <ThermalInvoiceCard invoice={invoice} />

          {invoice.savedAt && (
            <p className="mt-3 text-[11px] font-mono text-slate-500 text-center">
              Proof saved on {formatDateShort(invoice.savedAt)}
            </p>
          )}

          {shareNote && (
            <p
              role="status"
              className="mt-2.5 w-full max-w-[340px] px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2"
            >
              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{shareNote}</span>
            </p>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
          {canNativeFileShare ? (
            <button
              type="button"
              disabled={isSharing}
              onClick={handleMobileShareClick}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              {isSharing ? 'Preparing...' : 'Share Image on WhatsApp'}
            </button>
          ) : (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDesktopWhatsAppClick}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              Share via WhatsApp
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
