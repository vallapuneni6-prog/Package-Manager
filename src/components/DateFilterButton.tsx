import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, X } from 'lucide-react';
import { formatDateShort } from '../data/salonStore';
import { CalendarPanel } from './CalendarPanel';

interface DateFilterButtonProps {
  value: string; // '' or 'YYYY-MM-DD'
  onChange: (nextYmd: string) => void;
  ariaLabel?: string;
}

export const DateFilterButton: React.FC<DateFilterButtonProps> = ({
  value,
  onChange,
  ariaLabel = 'Filter by date',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const [isMobileModal, setIsMobileModal] = useState(false);

  const displayLabel = value ? formatDateShort(`${value}T12:00:00`) : '';

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (isMobileModal) return;
      const target = event.target as Node | null;
      if (
        target &&
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!panelRef.current || !panelRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isOpen, isMobileModal]);

  const handleToggle = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    const mobile = window.innerWidth < 640;
    setIsMobileModal(mobile);
    if (!mobile && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setAlignRight(rect.left + 308 > window.innerWidth - 12);
    }
    setIsOpen(true);
  };

  const handleSelectDate = (ymd: string) => {
    onChange(ymd);
    setIsOpen(false);
  };

  const handleClear = () => {
    onChange('');
    setIsOpen(false);
  };

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center w-full sm:w-auto max-w-full min-w-0 rounded-lg border transition-colors ${
        value
          ? 'bg-naturals-50 border-naturals-700/50 text-naturals-900'
          : isOpen
          ? 'bg-slate-50 border-naturals-700 ring-2 ring-naturals-700/20 text-slate-900'
          : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
      }`}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className={`flex-1 sm:flex-none flex items-center gap-1.5 sm:gap-2 pl-2.5 sm:pl-3 py-2 text-sm font-medium whitespace-nowrap cursor-pointer min-w-0 ${
          value ? 'pr-1' : 'pr-2.5 sm:pr-3'
        }`}
      >
        <Calendar
          className={`w-4 h-4 shrink-0 ${
            value || isOpen ? 'text-naturals-700' : 'text-slate-500'
          }`}
          aria-hidden="true"
        />
        <span
          className={
            value
              ? 'font-mono text-xs sm:text-sm font-semibold tabular-nums text-naturals-900 truncate'
              : 'text-slate-700 truncate'
          }
        >
          {displayLabel || 'Select Date'}
        </span>
      </button>

      {value && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleClear();
          }}
          aria-label="Clear selected date"
          title="Clear date filter"
          className="mr-1 p-1 rounded-md text-naturals-700 hover:text-naturals-900 hover:bg-naturals-100 transition-colors shrink-0 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}

      {isOpen &&
        (isMobileModal
          ? createPortal(
              <div
                className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/45"
                onClick={() => setIsOpen(false)}
              >
                <CalendarPanel
                  value={value}
                  onSelectDate={handleSelectDate}
                  onClear={handleClear}
                  onClose={() => setIsOpen(false)}
                  ariaLabel={ariaLabel}
                  isModal
                  panelRef={panelRef}
                />
              </div>,
              document.body
            )
          : (
            <div
              className={`absolute top-full mt-2 z-50 ${
                alignRight ? 'right-0' : 'left-0'
              }`}
            >
              <CalendarPanel
                value={value}
                onSelectDate={handleSelectDate}
                onClear={handleClear}
                onClose={() => setIsOpen(false)}
                ariaLabel={ariaLabel}
                panelRef={panelRef}
              />
            </div>
          ))}
    </div>
  );
};
