import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Plus, Search, Trash2, X } from 'lucide-react';
import { formatDateShort, normalizeMobile } from '../data/salonStore';
import { OWNER_EMAIL } from '../firebase';
import { ManagerAccount, OwnerAccount } from '../types/salon';

interface OwnersViewProps {
  owners: OwnerAccount[];
  managers: ManagerAccount[];
  currentUserEmail: string;
  onCreateOwner: (payload: {
    name: string;
    mobileNo: string;
    email: string;
    password: string;
  }) => Promise<void>;
  onDeleteOwner: (owner: OwnerAccount) => Promise<void>;
}

export const OwnersView: React.FC<OwnersViewProps> = ({
  owners,
  managers,
  currentUserEmail,
  onCreateOwner,
  onDeleteOwner,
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
  const [removingOwnerId, setRemovingOwnerId] = useState<string | null>(null);
  const [ownerToRemove, setOwnerToRemove] = useState<OwnerAccount | null>(null);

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

  const filteredOwners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return owners;
    return owners.filter(
      (own) =>
        own.name.toLowerCase().includes(q) ||
        own.mobileNo.includes(q) ||
        own.email.toLowerCase().includes(q)
    );
  }, [owners, searchQuery]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!name.trim()) {
      setFormError('Enter Owner Name.');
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
    if (owners.some((o) => o.email.toLowerCase() === cleanEmail) || cleanEmail === OWNER_EMAIL) {
      setFormError('An owner account with this Email ID already exists.');
      return;
    }
    if (managers.some((m) => m.email.toLowerCase() === cleanEmail)) {
      setFormError('This Email ID is already registered as a Manager.');
      return;
    }
    if (password.trim().length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }

    setIsSaving(true);
    setFormError('');
    try {
      await onCreateOwner({
        name: name.trim(),
        mobileNo: cleanMobile,
        email: cleanEmail,
        password: password.trim(),
      });
      setIsAddModalOpen(false);
    } catch (err) {
      let msg = 'Unable to save owner account.';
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

  const handleConfirmRemove = async () => {
    if (!ownerToRemove || removingOwnerId) return;
    setRemovingOwnerId(ownerToRemove.id);
    try {
      await onDeleteOwner(ownerToRemove);
      setOwnerToRemove(null);
    } finally {
      setRemovingOwnerId(null);
    }
  };

  const cleanCurrentEmail = currentUserEmail.trim().toLowerCase();
  const hasPrimaryListed = owners.some(
    (o) => o.email.toLowerCase() === OWNER_EMAIL
  );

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
            placeholder="Search owner name, mobile, or email"
            aria-label="Search owners"
            className="w-full pl-10 pr-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        <button
          type="button"
          onClick={() => setIsAddModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Add Owner
        </button>
      </div>

      {/* Owners Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm">
            <h2 className="font-display font-semibold text-slate-900">Owners</h2>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredOwners.length} of {owners.length} added accounts
            </span>
          </div>
          {!hasPrimaryListed && (
            <span className="text-xs text-slate-500">
              Primary Owner: <span className="font-mono text-slate-700">{OWNER_EMAIL}</span>
            </span>
          )}
        </div>

        {filteredOwners.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              {owners.length === 0 ? 'No additional owners added yet' : 'No owners found'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {owners.length === 0
                ? 'Click Add Owner to create an Email ID and Password login for another salon owner.'
                : 'Clear your search filter or click Add Owner to create a new owner login.'}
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
                  <th className="py-3 px-5 whitespace-nowrap">Added On</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredOwners.map((own) => {
                  const isSelf = own.email.toLowerCase() === cleanCurrentEmail;
                  return (
                    <tr key={own.id} className="hover:bg-slate-50/90 transition-colors">
                      <td className="py-3.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                        {own.name}
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-naturals-700">
                            (You)
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {own.mobileNo}
                      </td>
                      <td className="py-3.5 px-5 text-slate-700 whitespace-nowrap">
                        {own.email}
                      </td>
                      <td className="py-3.5 px-5 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                        {formatDateShort(own.createdAt)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {isSelf ? (
                          <span className="text-xs text-slate-400">Active session</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setOwnerToRemove(own)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Owner Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-owner-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2
                  id="add-owner-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  Add Owner
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create an Email ID and Password login with full Owner Dashboard access.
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
                <label htmlFor="own-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Name
                </label>
                <input
                  id="own-name"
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
                <label htmlFor="own-mobile" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Mobile No
                </label>
                <input
                  id="own-mobile"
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
                <label htmlFor="own-email" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Email ID
                </label>
                <input
                  id="own-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="owner@naturals.salon"
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
              </div>

              <div>
                <label htmlFor="own-password" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="own-password"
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
                  {isSaving ? 'Saving...' : 'Save Owner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Remove Owner Modal */}
      {ownerToRemove && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-owner-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2
                id="remove-owner-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                Remove Owner Access
              </h2>
              <button
                type="button"
                disabled={Boolean(removingOwnerId)}
                onClick={() => setOwnerToRemove(null)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-700">
                Remove Owner Dashboard access for{' '}
                <span className="font-semibold text-slate-900">{ownerToRemove.name}</span> (
                <span className="font-mono text-xs">{ownerToRemove.email}</span>)?
              </p>
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={Boolean(removingOwnerId)}
                  onClick={() => setOwnerToRemove(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={Boolean(removingOwnerId)}
                  onClick={handleConfirmRemove}
                  className="px-5 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {removingOwnerId ? 'Removing...' : 'Remove Owner'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
