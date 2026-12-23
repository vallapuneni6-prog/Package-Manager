import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  MessageCircle,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  DEFAULT_BRANCH_ID,
  DEFAULT_BRANCH_NAME,
  formatDateShort,
  normalizeMobile,
} from '../data/salonStore';
import { isValidUsername, normalizeUsername } from '../firebase';
import { ManagerAccount, OwnerAccount, SalonBranch } from '../types/salon';

interface SharedManagerCredentials {
  name: string;
  mobileNo: string;
  branchName: string;
  username: string;
  password: string;
}

interface ManagersViewProps {
  managers: ManagerAccount[];
  owners?: OwnerAccount[];
  branches: SalonBranch[];
  canCrud?: boolean;
  onCreateManager: (payload: {
    name: string;
    mobileNo: string;
    username: string;
    password: string;
    branchId: string;
    branchName: string;
  }) => Promise<void>;
  onUpdateManagerBranch: (
    managerId: string,
    branch: { id: string; name: string }
  ) => Promise<void>;
}

function buildCredentialsMessage(creds: SharedManagerCredentials): string {
  const loginUrl =
    typeof window !== 'undefined' ? window.location.origin : '';
  return [
    `Salon Package Manager - Login Details`,
    `Name: ${creds.name}`,
    `Branch: ${creds.branchName}`,
    `Username: ${creds.username}`,
    `Password: ${creds.password}`,
    loginUrl ? `App Link: ${loginUrl}` : '',
    `Select "Salon Manager" on the login screen and sign in using the username and password above.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export const ManagersView: React.FC<ManagersViewProps> = ({
  managers,
  owners = [],
  branches,
  canCrud = false,
  onCreateManager,
  onUpdateManagerBranch,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingBranchManager, setEditingBranchManager] =
    useState<ManagerAccount | null>(null);
  const [reassignBranchId, setReassignBranchId] = useState(DEFAULT_BRANCH_ID);
  const [reassignError, setReassignError] = useState('');
  const [isReassigning, setIsReassigning] = useState(false);

  const [sharedCreds, setSharedCreds] =
    useState<SharedManagerCredentials | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const [name, setName] = useState('');
  const [mobileNo, setMobileNo] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [branchId, setBranchId] = useState(DEFAULT_BRANCH_ID);
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const branchOptions = useMemo(() => {
    if (branches.length > 0) return branches;
    return [
      {
        id: DEFAULT_BRANCH_ID,
        name: DEFAULT_BRANCH_NAME,
        createdAt: '',
        createdBy: '',
      },
    ];
  }, [branches]);

  useEffect(() => {
    if (!isAddModalOpen) {
      setName('');
      setMobileNo('');
      setUsername('');
      setPassword('');
      setBranchId(branchOptions[0]?.id || DEFAULT_BRANCH_ID);
      setShowPassword(false);
      setFormError('');
      setIsSaving(false);
    }
  }, [isAddModalOpen, branchOptions]);

  useEffect(() => {
    if (!sharedCreds) {
      setCopiedCreds(false);
    }
  }, [sharedCreds]);

  const filteredManagers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return managers;
    return managers.filter(
      (mgr) =>
        mgr.name.toLowerCase().includes(q) ||
        mgr.mobileNo.includes(q) ||
        (mgr.username || '').toLowerCase().includes(q) ||
        (mgr.branchName || '').toLowerCase().includes(q)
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
    const cleanUsername = normalizeUsername(username);
    if (!isValidUsername(cleanUsername)) {
      setFormError(
        'Username must be 3–32 characters using lowercase letters, numbers, _ or - only.'
      );
      return;
    }
    if (
      managers.some((m) => normalizeUsername(m.username || '') === cleanUsername)
    ) {
      setFormError('A manager with this Username already exists.');
      return;
    }
    if (
      owners.some((o) => normalizeUsername(o.username || '') === cleanUsername)
    ) {
      setFormError('This Username is already registered as an Owner.');
      return;
    }
    const cleanPassword = password.trim();
    if (cleanPassword.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }

    const selectedBranch =
      branchOptions.find((b) => b.id === branchId) || branchOptions[0];

    setIsSaving(true);
    setFormError('');
    try {
      await onCreateManager({
        name: name.trim(),
        mobileNo: cleanMobile,
        username: cleanUsername,
        password: cleanPassword,
        branchId: selectedBranch.id,
        branchName: selectedBranch.name,
      });
      setIsAddModalOpen(false);
      setSharedCreds({
        name: name.trim(),
        mobileNo: cleanMobile,
        branchName: selectedBranch.name,
        username: cleanUsername,
        password: cleanPassword,
      });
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

  const handleCopyCredentials = async () => {
    if (!sharedCreds) return;
    const text = buildCredentialsMessage(sharedCreds);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      window.setTimeout(() => setCopiedCreds(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedCreds(true);
      window.setTimeout(() => setCopiedCreds(false), 2500);
    }
  };

  const buildWhatsAppShareUrl = (creds: SharedManagerCredentials): string => {
    const text = encodeURIComponent(buildCredentialsMessage(creds));
    const digits = normalizeMobile(creds.mobileNo);
    return digits.length === 10
      ? `https://wa.me/91${digits}?text=${text}`
      : `https://wa.me/?text=${text}`;
  };

  const openReassignModal = (mgr: ManagerAccount) => {
    setEditingBranchManager(mgr);
    setReassignBranchId(mgr.branchId || branchOptions[0]?.id || DEFAULT_BRANCH_ID);
    setReassignError('');
    setIsReassigning(false);
  };

  const handleReassignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBranchManager || isReassigning) return;
    const targetBranch =
      branchOptions.find((b) => b.id === reassignBranchId) || branchOptions[0];
    setIsReassigning(true);
    setReassignError('');
    try {
      await onUpdateManagerBranch(editingBranchManager.id, {
        id: targetBranch.id,
        name: targetBranch.name,
      });
      setEditingBranchManager(null);
    } catch (err) {
      setReassignError(
        err instanceof Error ? err.message : 'Unable to update manager branch.'
      );
    } finally {
      setIsReassigning(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative w-full sm:flex-1 sm:max-w-sm">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search manager name, mobile, or username"
            aria-label="Search managers"
            className="w-full pl-10 pr-3.5 py-2 text-base sm:text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
          />
        </div>

        {canCrud ? (
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add Manager
          </button>
        ) : (
          <span className="text-xs font-medium text-slate-500 self-start sm:self-auto">
            View only
          </span>
        )}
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
                  <th className="py-3 px-5 whitespace-nowrap">Salon Branch</th>
                  <th className="py-3 px-5 whitespace-nowrap">Mobile No</th>
                  <th className="py-3 px-5 whitespace-nowrap">Username</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Added On</th>
                  {canCrud && (
                    <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredManagers.map((mgr) => (
                  <tr key={mgr.id} className="hover:bg-slate-50/90 transition-colors">
                    <td className="py-3.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                      {mgr.name}
                    </td>
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <span className="text-slate-800">
                        {mgr.branchName || (
                          <span className="text-amber-700">
                            Unassigned (Defaults to Madinaguda)
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {mgr.mobileNo}
                    </td>
                    <td className="py-3.5 px-5 font-mono text-slate-800 whitespace-nowrap">
                      @{mgr.username}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {formatDateShort(mgr.createdAt)}
                    </td>
                    {canCrud && (
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openReassignModal(mgr)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          Change Branch
                        </button>
                      </td>
                    )}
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
                  Set a simple username and password to share with the manager.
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
                <label htmlFor="mgr-branch" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Salon Branch
                </label>
                <select
                  id="mgr-branch"
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    if (formError) setFormError('');
                  }}
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
                >
                  {branchOptions.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                {branches.length === 0 && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Add more salon branches in the Branches tab to assign managers to specific outlets.
                  </p>
                )}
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
                <label htmlFor="mgr-username" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Username
                </label>
                <input
                  id="mgr-username"
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''));
                    if (formError) setFormError('');
                  }}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="e.g. priya_mdn"
                  className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  3–32 characters using lowercase letters, numbers, _ or - only.
                </p>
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

      {/* Share Manager Credentials Modal */}
      {sharedCreds && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-mgr-creds-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2
                  id="share-mgr-creds-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  Manager Login Created
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Copy or send these credentials to {sharedCreds.name} now.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSharedCreds(null)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Branch</span>
                  <span className="font-medium text-slate-900 text-right">
                    {sharedCreds.branchName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Username</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {sharedCreds.username}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Password</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {sharedCreds.password}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                For security, the password is not stored in plain text after you close this window.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyCredentials}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                >
                  {copiedCreds ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-slate-500" aria-hidden="true" />
                      Copy Login
                    </>
                  )}
                </button>
                <a
                  href={buildWhatsAppShareUrl(sharedCreds)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  Share on WhatsApp
                </a>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSharedCreds(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Change Manager Branch Modal */}
      {editingBranchManager && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reassign-branch-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2
                  id="reassign-branch-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  Change Manager Branch
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingBranchManager.name} (@{editingBranchManager.username})
                </p>
              </div>
              <button
                type="button"
                disabled={isReassigning}
                onClick={() => setEditingBranchManager(null)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReassignSubmit} className="p-6 space-y-4">
              {reassignError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {reassignError}
                </div>
              )}

              <div>
                <label
                  htmlFor="reassign-mgr-branch"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Assigned Salon Branch
                </label>
                <select
                  id="reassign-mgr-branch"
                  value={reassignBranchId}
                  onChange={(e) => setReassignBranchId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 cursor-pointer"
                >
                  {branchOptions.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  This manager will immediately only see and manage packages belonging to the selected branch upon next login.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isReassigning}
                  onClick={() => setEditingBranchManager(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReassigning}
                  className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {isReassigning ? 'Updating...' : 'Update Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
