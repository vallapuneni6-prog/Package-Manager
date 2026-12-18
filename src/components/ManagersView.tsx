import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Plus, Search, X } from 'lucide-react';
import { formatDateShort, normalizeMobile } from '../data/salonStore';
import { ManagerAccount, OwnerAccount } from '../types/salon';

interface ManagersViewProps {
  managers: ManagerAccount[];
  owners?: OwnerAccount[];
  onCreateManager: (payload: {
    name: string;
    mobileNo: string;
    email: string;
    password: string;
  }) => Promise<void>;
}

export const ManagersView: React.FC<ManagersViewProps> = ({
  managers,
  owners = [],
  onCreateManager,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [mobileNo, setMobileNo] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isAddModalOpen) {
      setName('');
      setMobileNo('');
      setEmail('');
      setPassword('');
      setShowPassword(false);
      setFormError('');
      setIsSaving(false);
    }
  }, [isAddModalOpen]);

  const filteredManagers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return managers;
    return managers.filter(
      (mgr) =>
        mgr.name.toLowerCase().includes(q) ||
        mgr.mobileNo.includes(q) ||
        mgr.email.toLowerCase().includes(q)
    );
  }, [managers, searchQuery]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!name.trim()) {
      setFormError('Enter Manager Name.');
      return;
    }
    const cleanMobile = normalizeMobile(mobileNo);
    if (cleanMobile.length < 10) {
      setFormError('Enter a valid 10-digit Mobile No.');
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFormError('Enter a valid Email ID.');
      return;
    }
    if (managers.some((m) => m.email.toLowerCase() === cleanEmail)) {
      setFormError('A manager with this Email ID already exists.');
      return;
    }
    if (owners.some((o) => o.email.toLowerCase() === cleanEmail)) {
      setFormError('This Email ID is already registered as an Owner.');
      return;
    }
    if (password.trim().length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }

    setIsSaving(true);
    setFormError('');
    try {
      await onCreateManager({
        name: name.trim(),
        mobileNo: cleanMobile,
        email: cleanEmail,
        password: password.trim(),
      });
      setIsAddModalOpen(false);
    } catch (err) {
      let msg = 'Unable to save manager account.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          msg = parsed.error || err.message;
        } catch {
          msg = err.message;
        }
      }
      setFormError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search manager name, mobile, or email"
            aria-label="Search managers"
            className="w-full pl-10 pr-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        <button
          type="button"
          onClick={() => setIsAddModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Add Manager
        </button>
      </div>

      {/* Managers Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm">
            <h2 className="font-display font-semibold text-slate-900">Managers</h2>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredManagers.length} of {managers.length} accounts
            </span>
          </div>
        </div>

        {filteredManagers.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">No managers found</p>
            <p className="text-xs text-slate-500 mt-1">
              Clear your search filter or click Add Manager to create an account.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5 whitespace-nowrap">Name</th>
                  <th className="py-3 px-5 whitespace-nowrap">Mobile No</th>
                  <th className="py-3 px-5 whitespace-nowrap">Email ID</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Added On</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredManagers.map((mgr) => (
                  <tr key={mgr.id} className="hover:bg-slate-50/90 transition-colors">
                    <td className="py-3.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                      {mgr.name}
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {mgr.mobileNo}
                    </td>
                    <td className="py-3.5 px-5 text-slate-700 whitespace-nowrap">
                      {mgr.email}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {formatDateShort(mgr.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Manager Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-manager-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2
                  id="add-manager-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  Add Manager
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create a manager account for front-desk package access.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {formError}
                </div>
              )}

              <div>
                <label htmlFor="mgr-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Name
                </label>
                <input
                  id="mgr-name"
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="Enter full name"
                  autoFocus
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>

              <div>
                <label htmlFor="mgr-mobile" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Mobile No
                </label>
                <input
                  id="mgr-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={mobileNo}
                  onChange={(e) => {
                    setMobileNo(normalizeMobile(e.target.value));
                    if (formError) setFormError('');
                  }}
                  placeholder="10-digit mobile number"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>

              <div>
                <label htmlFor="mgr-email" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Email ID
                </label>
                <input
                  id="mgr-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="manager@naturals.salon"
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>

              <div>
                <label htmlFor="mgr-password" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="mgr-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="Minimum 6 characters"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isSaving ? 'Saving...' : 'Save Manager'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
