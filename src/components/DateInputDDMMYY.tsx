import React, { useEffect, useState } from 'react';
import { Calendar } from 'lucide-react';
import { formatDateShort, parseDateToYmd } from '../data/salonStore';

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

  useEffect(() => {
    setTextValue(formatDateShort(value));
  }, [value]);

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
        className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
      />
      <div className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors">
        <Calendar className="w-4 h-4 pointer-events-none" aria-hidden="true" />
        <input
          type="date"
          value={value}
          onChange={(e) => {
            if (e.target.value) {
              onChange(e.target.value);
            }
          }}
          aria-label="Open calendar picker"
          title="Select date"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>
    </div>
  );
};
