import React, { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import {
  DEFAULT_BRANCH_ID,
  DEFAULT_BRANCH_NAME,
  ImportedPackageInput,
} from '../data/salonStore';
import { SalonBranch } from '../types/salon';
import {
  downloadSamplePackagesCsv,
  ParsedImportResult,
  parsePackagesImportFile,
} from '../utils/packageCsv';

interface ImportPackagesModalProps {
  isOpen: boolean;
  branches?: SalonBranch[];
  defaultBranchId?: string;
  onClose: () => void;
  onConfirmImport: (
    items: ImportedPackageInput[],
    branchId: string
  ) => Promise<void> | void;
}

export const ImportPackagesModal: React.FC<ImportPackagesModalProps> = ({
  isOpen,
  branches = [],
  defaultBranchId,
  onClose,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [parseResult, setParseResult] = useState<ParsedImportResult | null>(null);
  const [fileError, setFileError] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState(
    defaultBranchId || branches[0]?.id || DEFAULT_BRANCH_ID
  );

  useEffect(() => {
    if (!isOpen) {
      setFileName('');
      setParseResult(null);
      setFileError('');
      setIsImporting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } else {
      setSelectedBranchId(
        defaultBranchId && defaultBranchId !== 'all' && defaultBranchId !== '__unassigned__'
          ? defaultBranchId
          : branches[0]?.id || DEFAULT_BRANCH_ID
      );
    }
  }, [isOpen, defaultBranchId, branches]);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileError('');
    setFileName(file.name);

    try {
      const text = await file.text();
      const parsed = parsePackagesImportFile(text, file.name);
      setParseResult(parsed);
      if (parsed.items.length === 0 && parsed.skippedReasons.length > 0) {
        setFileError(parsed.skippedReasons[0]);
      }
    } catch {
      setFileError('Unable to read the selected file.');
      setParseResult(null);
    }
  };

  const handleImportSubmit = async () => {
    if (!parseResult || parseResult.items.length === 0 || isImporting) return;
    setIsImporting(true);
    setFileError('');
    try {
      await onConfirmImport(parseResult.items, selectedBranchId);
      onClose();
    } catch (err) {
      let msg = 'Unable to import packages. Please retry.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          msg = parsed.error || err.message;
        } catch {
          msg = err.message;
        }
      }
      if (/insufficient permissions|permission[-_]denied/i.test(msg)) {
        msg =
          'Missing or insufficient Firestore permissions. Please publish the latest firestore.rules in your Firebase Console (Firestore > Rules) for database ai-studio-salonpackagemana-716c5f22-def2-4ed8-b71a-c09fae7541d0 and try again.';
      }
      setFileError(msg);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-packages-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2
              id="import-packages-title"
              className="font-display text-lg font-semibold text-slate-900"
            >
              Import Packages
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a CSV or JSON file. Active and closed packages (service value ≤ 0) will all be saved.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {fileError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
            >
              {fileError}
            </div>
          )}

          {branches.length > 0 && (
            <div>
              <label
                htmlFor="import-branch-select"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                Default Salon Branch
              </label>
              <select
                id="import-branch-select"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                Rows without a &quot;Branch&quot; column will be saved to this salon branch.
              </p>
            </div>
          )}

          {branches.length === 0 && (
            <p className="text-xs text-slate-500">
              Importing into <strong className="text-slate-700">{DEFAULT_BRANCH_NAME}</strong>. Add branches in the Branches tab to import separately per outlet.
            </p>
          )}

          {/* File Drop / Picker */}
          <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50">
            <FileSpreadsheet
              className="w-8 h-8 text-slate-400 mx-auto mb-2"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-900">
              {fileName || 'Select a CSV or JSON packages file'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Expected date format: DD-MM-YY. Rows with Service Value or Balance ≤ 0 are saved as Closed.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                {fileName ? 'Choose Another File' : 'Choose File'}
              </button>
              <button
                type="button"
                onClick={downloadSamplePackagesCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Sample CSV
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>

          {/* Import Summary Preview */}
          {parseResult && parseResult.items.length > 0 && (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-800">Ready to import</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {parseResult.items.length} packages
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-600 tabular-nums">
                <span>
                  Active:{' '}
                  <strong className="font-mono text-naturals-700">
                    {parseResult.activeCount}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Closed (saved to records):{' '}
                  <strong className="font-mono text-slate-900">
                    {parseResult.closedCount}
                  </strong>
                </span>
              </div>
              {parseResult.skippedReasons.length > 0 && (
                <p className="text-xs text-amber-700 pt-1 border-t border-slate-200">
                  Skipped {parseResult.skippedReasons.length} invalid row(s):{' '}
                  {parseResult.skippedReasons[0]}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              disabled={isImporting}
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!parseResult || parseResult.items.length === 0 || isImporting}
              onClick={handleImportSubmit}
              className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isImporting ? 'Importing...' : 'Import Packages'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
