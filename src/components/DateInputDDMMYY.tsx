import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar } from 'lucide-react';
import { formatDateShort, parseDateToYmd } from '../data/salonStore';
import { CalendarPanel } from './CalendarPanel';

interface DateInputDDMMYYProps {
  id: string;
  value: string; // YYYY-MM-DD
  onChange: (nextYmd: string) => void;
  ariaLabel?: string;
}

export const DateInputDDMMYY: React.FC<DateInputDDMMYYProps> = ({
  id,
  value,
  onChange,
  ariaLabel = 'Date in DD-MM-YY format',
}) => {
  const [textValue, setTextValue] = useState(() => formatDateShort(value));
  const [isOpen, setIsOpen] = useState(false);
  const [isMobileModal, setIsMobileModal] = useState(false);
  const [desktopPos, setDesktopPos] = useState<{
    top: number;
    left: number;
  }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTextValue(formatDateShort(value));
  }, [value]);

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
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        (!panelRef.current || !panelRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    const handleReposition = () => {
      if (!isMobileModal && isOpen) {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('resize', handleReposition);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('resize', handleReposition);
    };
  }, [isOpen, isMobileModal]);

  const handleTextChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d-/]/g, '').slice(0, 8);
    setTextValue(cleaned);
    if (/^\d{2}[-/]\d{2}[-/]\d{2}$/.test(cleaned)) {
      const parsed = parseDateToYmd(cleaned);
      if (parsed) {
        onChange(parsed);
      }
    }
  };

  const handleBlur = () => {
    const parsed = parseDateToYmd(textValue);
    if (parsed) {
      onChange(parsed);
      setTextValue(formatDateShort(parsed));
    } else {
      setTextValue(formatDateShort(value));
    }
  };

  const handleTogglePicker = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    const mobile = window.innerWidth < 640;
    setIsMobileModal(mobile);
    if (!mobile && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const panelWidth = 304;
      const estimatedHeight = 356;
      const left = Math.max(
        12,
        Math.min(rect.right - panelWidth, window.innerWidth - panelWidth - 12)
      );
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const top =
        spaceBelow >= estimatedHeight
          ? rect.bottom + 8
          : Math.max(12, rect.top - estimatedHeight - 8);
      setDesktopPos({ top, left });
    }
    setIsOpen(true);
  };

  const handleSelectDate = (nextYmd: string) => {
    onChange(nextYmd);
    setTextValue(formatDateShort(nextYmd));
    setIsOpen(false);
  };

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={textValue}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        placeholder="DD-MM-YY"
        aria-label={ariaLabel}
        className="w-full pl-3.5 pr-10 py-2.5 text-base sm:text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
      />
      <button
        ref={triggerRef}
        type="button"
        onClick={handleTogglePicker}
        aria-label="Open calendar picker"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        title="Select date"
        className={`absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
          isOpen
            ? 'text-naturals-700 bg-naturals-50'
            : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100'
        }`}
      >
        <Calendar className="w-4 h-4 pointer-events-none" aria-hidden="true" />
      </button>

      {isOpen &&
        createPortal(
          isMobileModal ? (
            <div
              className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/45"
              onClick={() => setIsOpen(false)}
            >
              <CalendarPanel
                value={value}
                onSelectDate={handleSelectDate}
                onClose={() => setIsOpen(false)}
                ariaLabel={ariaLabel}
                isModal
                panelRef={panelRef}
              />
            </div>
          ) : (
            <div
              style={{ top: desktopPos.top, left: desktopPos.left }}
              className="fixed z-[70]"
            >
              <CalendarPanel
                value={value}
                onSelectDate={handleSelectDate}
                onClose={() => setIsOpen(false)}
                ariaLabel={ariaLabel}
                panelRef={panelRef}
              />
            </div>
          ),
          document.body
        )}
    </div>
  );
};
