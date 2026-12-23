import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Image as ImageIcon, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  computeInvoiceRenumberPlan,
  DEFAULT_BRANCH_ID,
  DEFAULT_BRANCH_NAME,
  formatCurrency,
  formatDateShort,
  getSoldPackageServicesUsed,
  InvoiceRenumberPlanItem,
  makeBranchId,
  normalizeBranchCode,
} from '../data/salonStore';
import {
  Customer,
  ManagerAccount,
  RegularInvoice,
  SalonBranch,
  SoldPackage,
} from '../types/salon';
import { convertUploadedLogoToThermalDataUrl } from '../utils/thermalInvoicePdf';

interface BranchesViewProps {
  branches: SalonBranch[];
  managers: ManagerAccount[];
  soldPackages: SoldPackage[];
  regularInvoices?: RegularInvoice[];
  customers: Customer[];
  canCrud?: boolean;
  canAssignLegacy?: boolean;
  onCreateBranch: (payload: {
    id?: string;
    name: string;
    code?: string;
    address?: string;
    phone?: string;
    gstin?: string;
    logoDataUrl?: string;
  }) => Promise<void>;
  onUpdateBranch: (
    branchId: string,
    payload: {
      name: string;
      code?: string;
      address?: string;
      phone?: string;
      gstin?: string;
      logoDataUrl?: string;
    }
  ) => Promise<void>;
  onDeleteBranch: (branch: SalonBranch) => Promise<void>;
  onAssignLegacyRecords: (targetBranch: {
    id: string;
    name: string;
    code?: string;
  }) => Promise<void>;
  onFixInvoiceNumbers?: (items: InvoiceRenumberPlanItem[]) => Promise<void>;
}

export const BranchesView: React.FC<BranchesViewProps> = ({
  branches,
  managers,
  soldPackages,
  regularInvoices = [],
  customers,
  canCrud = false,
  canAssignLegacy = false,
  onCreateBranch,
  onUpdateBranch,
  onDeleteBranch,
  onAssignLegacyRecords,
  onFixInvoiceNumbers,
}) => {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<SalonBranch | null>(null);
  const [deletingBranch, setDeletingBranch] = useState<SalonBranch | null>(null);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [logoError, setLogoError] = useState('');
  const [isProcessingLogo, setIsProcessingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const [legacyTargetId, setLegacyTargetId] = useState<string>(DEFAULT_BRANCH_ID);
  const [isAssigningLegacy, setIsAssigningLegacy] = useState(false);
  const [legacyError, setLegacyError] = useState('');

  const [isRenumberModalOpen, setIsRenumberModalOpen] = useState(false);
  const [isRenumbering, setIsRenumbering] = useState(false);
  const [renumberError, setRenumberError] = useState('');

  useEffect(() => {
    if (!isFormOpen) {
      setEditingBranch(null);
      setName('');
      setCode('');
      setPhone('');
      setGstin('');
      setAddress('');
      setLogoDataUrl('');
      setLogoError('');
      setIsProcessingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
      setFormError('');
      setIsSaving(false);
    }
  }, [isFormOpen]);

  useEffect(() => {
    if (!deletingBranch) {
      setDeleteError('');
      setIsDeleting(false);
    }
  }, [deletingBranch]);

  useEffect(() => {
    if (branches.length > 0 && !branches.some((b) => b.id === legacyTargetId)) {
      const preferred = branches.find((b) => b.id === DEFAULT_BRANCH_ID) || branches[0];
      setLegacyTargetId(preferred.id);
    }
  }, [branches, legacyTargetId]);

  const legacyCounts = useMemo(() => {
    const packages = soldPackages.filter((sp) => !sp.branchId).length;
    const custs = customers.filter((c) => !c.branchId).length;
    const mgrs = managers.filter((m) => !m.branchId).length;
    return {
      packages,
      customers: custs,
      managers: mgrs,
      total: packages + custs + mgrs,
    };
  }, [soldPackages, customers, managers]);

  const renumberPlan = useMemo(
    () => computeInvoiceRenumberPlan(branches, soldPackages, regularInvoices),
    [branches, soldPackages, regularInvoices]
  );

  const branchStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        managersCount: number;
        activeCount: number;
        closedCount: number;
        pendingBalance: number;
        totalValue: number;
      }
    >();

    for (const b of branches) {
      map.set(b.id, {
        managersCount: 0,
        activeCount: 0,
        closedCount: 0,
        pendingBalance: 0,
        totalValue: 0,
      });
    }

    for (const mgr of managers) {
      const bId = mgr.branchId;
      if (!bId) continue;
      const entry = map.get(bId);
      if (entry) entry.managersCount += 1;
    }

    for (const sp of soldPackages) {
      const bId = sp.branchId;
      if (!bId) continue;
      const entry = map.get(bId);
      if (!entry) continue;
      const used = getSoldPackageServicesUsed(sp);
      const balance = sp.serviceValue - used;
      entry.totalValue += sp.packageValue;
      entry.pendingBalance += Math.max(0, balance);
      if (sp.serviceValue > 0 && balance > 0) {
        entry.activeCount += 1;
      } else {
        entry.closedCount += 1;
      }
    }

    return map;
  }, [branches, managers, soldPackages]);

  const openAddModal = () => {
    setEditingBranch(null);
    setName('');
    setCode('');
    setPhone('');
    setGstin('');
    setAddress('');
    setLogoDataUrl('');
    setLogoError('');
    setIsProcessingLogo(false);
    if (logoInputRef.current) logoInputRef.current.value = '';
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditModal = (branch: SalonBranch) => {
    setEditingBranch(branch);
    setName(branch.name);
    setCode(branch.code || '');
    setPhone(branch.phone || '');
    setGstin(branch.gstin || '');
    setAddress(branch.address || '');
    setLogoDataUrl(branch.logoDataUrl || '');
    setLogoError('');
    setIsProcessingLogo(false);
    if (logoInputRef.current) logoInputRef.current.value = '';
    setFormError('');
    setIsFormOpen(true);
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError('');
    setIsProcessingLogo(true);
    try {
      const converted = await convertUploadedLogoToThermalDataUrl(file);
      setLogoDataUrl(converted);
    } catch (err) {
      setLogoError(
        err instanceof Error ? err.message : 'Unable to process logo image.'
      );
    } finally {
      setIsProcessingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleRemoveLogo = () => {
    setLogoDataUrl('');
    setLogoError('');
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isProcessingLogo) return;

    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('Enter Salon Branch Name.');
      return;
    }

    const derivedId = editingBranch ? editingBranch.id : makeBranchId(cleanName);
    if (!editingBranch && branches.some((b) => b.id === derivedId)) {
      setFormError('A branch with a similar name already exists.');
      return;
    }

    setIsSaving(true);
    setFormError('');
    try {
      if (editingBranch) {
        await onUpdateBranch(editingBranch.id, {
          name: cleanName,
          code: normalizeBranchCode(code),
          phone: phone.trim(),
          gstin: gstin.trim(),
          address: address.trim(),
          logoDataUrl,
        });
      } else {
        await onCreateBranch({
          id: derivedId,
          name: cleanName,
          code: normalizeBranchCode(code),
          phone: phone.trim(),
          gstin: gstin.trim(),
          address: address.trim(),
          logoDataUrl,
        });
      }
      setIsFormOpen(false);
    } catch (err) {
      let msg = 'Unable to save branch.';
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

  const handleConfirmDelete = async () => {
    if (!deletingBranch || isDeleting) return;
    const stats = branchStatsMap.get(deletingBranch.id);
    if (
      stats &&
      (stats.managersCount > 0 || stats.activeCount + stats.closedCount > 0)
    ) {
      setDeleteError(
        'Move assigned managers and packages to another branch before deleting this branch.'
      );
      return;
    }
    setIsDeleting(true);
    setDeleteError('');
    try {
      await onDeleteBranch(deletingBranch);
      setDeletingBranch(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Unable to delete branch.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleLegacyAssign = async () => {
    if (isAssigningLegacy || legacyCounts.total === 0) return;
    setIsAssigningLegacy(true);
    setLegacyError('');
    try {
      const selected = branches.find((b) => b.id === legacyTargetId);
      if (selected) {
        await onAssignLegacyRecords({
          id: selected.id,
          name: selected.name,
          code: selected.code,
        });
      } else {
        // Auto-create default branch first if none exist yet
        await onCreateBranch({
          id: DEFAULT_BRANCH_ID,
          name: DEFAULT_BRANCH_NAME,
          code: 'MDN',
          address: 'Plot No.92, 3rd Floor, Spring Chambers, Madinaguda, Hyderabad, 500049',
          phone: '8885879444',
          gstin: '36ACBFA9565H1Z6',
        });
        await onAssignLegacyRecords({
          id: DEFAULT_BRANCH_ID,
          name: DEFAULT_BRANCH_NAME,
          code: 'MDN',
        });
      }
    } catch (err) {
      setLegacyError(
        err instanceof Error
          ? err.message
          : 'Unable to assign existing records.'
      );
    } finally {
      setIsAssigningLegacy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-sm text-slate-600">
            Create salon branches and isolate each manager&apos;s customer packages to their assigned branch.
          </p>
        </div>

        {canCrud ? (
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add Branch
          </button>
        ) : (
          <span className="text-xs font-medium text-slate-500 self-start sm:self-auto">
            View only
          </span>
        )}
      </div>

      {/* One-click Migration Banner for Unassigned Legacy Records */}
      {canAssignLegacy && legacyCounts.total > 0 && (
        <div className="p-4 sm:p-5 bg-amber-50 border border-amber-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-amber-950">
              Unassigned existing records detected
            </h3>
            <p className="text-xs text-amber-900">
              Found <span className="font-mono font-semibold">{legacyCounts.packages}</span> packages,{' '}
              <span className="font-mono font-semibold">{legacyCounts.customers}</span> customers, and{' '}
              <span className="font-mono font-semibold">{legacyCounts.managers}</span> managers created before multi-branch setup. Assign them to a salon branch so managers can access their branch records.
            </p>
            {legacyError && (
              <p className="text-xs font-medium text-red-700 pt-1">{legacyError}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {branches.length > 0 && (
              <select
                value={legacyTargetId}
                onChange={(e) => setLegacyTargetId(e.target.value)}
                aria-label="Target branch for unassigned records"
                className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/30 cursor-pointer"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={isAssigningLegacy}
              onClick={handleLegacyAssign}
              className="px-4 py-2 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isAssigningLegacy
                ? 'Assigning...'
                : branches.length > 0
                ? 'Assign Unassigned Records'
                : 'Create Madinaguda & Assign'}
            </button>
          </div>
        </div>
      )}

      {/* Missing Branch Receipt Code Warning */}
      {canCrud && renumberPlan.missingCodeBranches.length > 0 && (
        <div className="p-4 sm:p-5 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
          <h3 className="text-sm font-semibold text-amber-950">
            Receipt code missing for{' '}
            {renumberPlan.missingCodeBranches.length === 1
              ? renumberPlan.missingCodeBranches[0].name
              : `${renumberPlan.missingCodeBranches.length} branches`}
          </h3>
          <p className="text-xs text-amber-900">
            Set a Receipt Code (for example <span className="font-mono font-semibold">MDN</span>) via{' '}
            <strong>Edit</strong> on{' '}
            {renumberPlan.missingCodeBranches.map((b) => b.name).join(', ')} so all new invoices use your predefined salon code.
          </p>
        </div>
      )}

      {/* One-click Fix Mismatched Invoice Numbers Banner */}
      {canAssignLegacy && onFixInvoiceNumbers && renumberPlan.items.length > 0 && (
        <div className="p-4 sm:p-5 bg-amber-50 border border-amber-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-amber-950">
              {renumberPlan.items.length}{' '}
              {renumberPlan.items.length === 1 ? 'invoice uses' : 'invoices use'} a different code
            </h3>
            <p className="text-xs text-amber-900">
              Found existing packages or regular bills that don&apos;t match their branch&apos;s predefined receipt code (for example <span className="font-mono font-semibold">SLN-####</span>). Preview and renumber them sequentially in chronological order.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setRenumberError('');
              setIsRenumberModalOpen(true);
            }}
            className="px-4 py-2 text-xs font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start lg:self-auto"
          >
            Review &amp; Fix Invoice Numbers
          </button>
        </div>
      )}

      {/* Branches Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm">
            <h2 className="font-display font-semibold text-slate-900">Salon Branches</h2>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {branches.length} {branches.length === 1 ? 'branch' : 'branches'}
            </span>
          </div>
        </div>

        {branches.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <Building2 className="w-8 h-8 text-slate-300 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-900">No salon branches added yet</p>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Add your first branch (for example, Main Branch · Madinaguda) so you can assign managers and keep branch package data separate.
            </p>
            {canCrud && (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add First Branch
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5 whitespace-nowrap">Branch</th>
                  <th className="py-3 px-5 whitespace-nowrap">Invoice Details</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Managers</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Packages</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Pending Balance</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Total Value</th>
                  {canCrud && (
                    <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {branches.map((branch) => {
                  const st = branchStatsMap.get(branch.id) ?? {
                    managersCount: 0,
                    activeCount: 0,
                    closedCount: 0,
                    pendingBalance: 0,
                    totalValue: 0,
                  };
                  const canDelete =
                    st.managersCount === 0 && st.activeCount + st.closedCount === 0;

                  return (
                    <tr key={branch.id} className="hover:bg-slate-50/90 transition-colors">
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          {branch.logoDataUrl ? (
                            <div
                              className="w-12 h-8 bg-white border border-slate-200 rounded flex items-center justify-center p-1 shrink-0"
                              title="Custom B&W thermal logo"
                            >
                              <img
                                src={branch.logoDataUrl}
                                alt={`${branch.name} logo`}
                                className="max-w-full max-h-full object-contain"
                              />
                            </div>
                          ) : null}
                          <div className="min-w-0">
                            <span className="font-medium text-slate-900 block">
                              {branch.name}
                            </span>
                            <span className="text-xs font-mono text-slate-500">
                              {branch.code ? `${branch.code} · ` : ''}ID: {branch.id}
                              {branch.logoDataUrl ? ' · Custom logo' : ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-slate-600 max-w-xs">
                        <span className="block truncate">
                          {branch.phone ? `Phone: ${branch.phone}` : 'No phone set'}
                          {branch.gstin ? ` · GSTIN: ${branch.gstin}` : ''}
                        </span>
                        {branch.address && (
                          <span className="block truncate text-slate-500 mt-0.5">
                            {branch.address}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {st.managersCount}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <span className="font-mono tabular-nums text-slate-900">
                          {st.activeCount} active
                        </span>
                        <span className="block text-xs font-mono tabular-nums text-slate-500">
                          {st.closedCount} closed
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono font-semibold tabular-nums text-naturals-700 whitespace-nowrap">
                        {formatCurrency(st.pendingBalance)}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatCurrency(st.totalValue)}
                      </td>
                      {canCrud && (
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(branch)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingBranch(branch)}
                              disabled={!canDelete}
                              title={
                                canDelete
                                  ? 'Delete branch'
                                  : 'Move assigned managers and packages before deleting'
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Branch Modal */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="branch-modal-title"
        >
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <div>
                <h2
                  id="branch-modal-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  {editingBranch ? 'Edit Branch' : 'Add Branch'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Details entered here appear on thermal receipts for this salon branch.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="branch-name" className="block text-sm font-medium text-slate-800 mb-1.5">
                    Branch Name
                  </label>
                  <input
                    id="branch-name"
                    type="text"
                    maxLength={120}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="e.g. Main Branch · Kukatpally"
                    autoFocus
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>

                <div>
                  <label htmlFor="branch-code" className="block text-sm font-medium text-slate-800 mb-1.5">
                    Receipt Code
                  </label>
                  <input
                    id="branch-code"
                    type="text"
                    maxLength={8}
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                      if (formError) setFormError('');
                    }}
                    placeholder="e.g. KKP"
                    className="w-full px-3.5 py-2.5 text-sm font-mono uppercase text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="branch-phone" className="block text-sm font-medium text-slate-800 mb-1.5">
                    Salon Phone
                  </label>
                  <input
                    id="branch-phone"
                    type="tel"
                    maxLength={20}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="8885879444"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>

                <div>
                  <label htmlFor="branch-gstin" className="block text-sm font-medium text-slate-800 mb-1.5">
                    GSTIN (Optional)
                  </label>
                  <input
                    id="branch-gstin"
                    type="text"
                    maxLength={30}
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="36ACBFA9565H1Z6"
                    className="w-full px-3.5 py-2.5 text-sm font-mono uppercase text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="branch-address" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Address (Optional)
                </label>
                <textarea
                  id="branch-address"
                  rows={2}
                  maxLength={300}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, Area, City, PIN"
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700 resize-none"
                />
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="branch-logo-input"
                    className="block text-sm font-medium text-slate-800"
                  >
                    Branch Logo (Optional)
                  </label>
                  {logoDataUrl && (
                    <span className="text-[11px] font-medium text-slate-500">
                      B&amp;W thermal ready
                    </span>
                  )}
                </div>

                <input
                  ref={logoInputRef}
                  id="branch-logo-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,image/*"
                  onChange={handleLogoFileChange}
                  className="hidden"
                />

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50/70">
                  <div className="w-full sm:w-44 h-16 bg-white border border-slate-300 rounded-md flex items-center justify-center p-2 shrink-0">
                    {isProcessingLogo ? (
                      <span className="text-xs text-slate-500">Converting to B&amp;W...</span>
                    ) : logoDataUrl ? (
                      <img
                        src={logoDataUrl}
                        alt="Branch thermal logo preview"
                        className="max-w-full max-h-full object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-0.5 text-slate-400">
                        <ImageIcon className="w-4 h-4" aria-hidden="true" />
                        <span className="text-[11px]">Default Logo</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isProcessingLogo || isSaving}
                        onClick={() => logoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                        {logoDataUrl ? 'Change Logo' : 'Upload Logo'}
                      </button>

                      {logoDataUrl && (
                        <button
                          type="button"
                          disabled={isProcessingLogo || isSaving}
                          onClick={handleRemoveLogo}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Remove Logo
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] leading-snug text-slate-500">
                      Auto-converted to black &amp; white for thermal print. Leave empty to use the default logo.
                    </p>
                  </div>
                </div>

                {logoError && (
                  <p role="alert" className="text-xs font-medium text-red-700">
                    {logoError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isSaving || isProcessingLogo}
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || isProcessingLogo}
                  className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isSaving
                    ? 'Saving...'
                    : editingBranch
                    ? 'Save Changes'
                    : 'Save Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Branch Confirmation Modal */}
      {deletingBranch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-branch-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2
                id="delete-branch-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                Delete Branch
              </h2>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingBranch(null)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {deleteError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {deleteError}
                </div>
              )}
              <p className="text-sm text-slate-700">
                Delete <strong className="text-slate-900">{deletingBranch.name}</strong>? This only removes the branch entry; no packages or managers are attached to it.
              </p>
              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeletingBranch(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={handleConfirmDelete}
                  className="px-5 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {isDeleting ? 'Deleting...' : 'Delete Branch'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fix Invoice Numbers Preview Modal */}
      {isRenumberModalOpen && onFixInvoiceNumbers && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="renumber-modal-title"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <div>
                <h2
                  id="renumber-modal-title"
                  className="font-display text-lg font-semibold text-slate-900"
                >
                  Fix Invoice Numbers
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Updates {renumberPlan.items.length}{' '}
                  {renumberPlan.items.length === 1 ? 'record' : 'records'} chronologically (oldest to newest) using each branch&apos;s predefined receipt code.
                </p>
              </div>
              <button
                type="button"
                disabled={isRenumbering}
                onClick={() => setIsRenumberModalOpen(false)}
                aria-label="Close modal"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1">
              {renumberError && (
                <div
                  role="alert"
                  className="m-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {renumberError}
                </div>
              )}

              <table className="w-full text-left border-collapse text-sm">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4">Current</th>
                    <th className="py-2.5 px-4">New</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {renumberPlan.items.map((item) => (
                    <tr key={`${item.kind}_${item.id}`} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {item.dateYmd ? formatDateShort(`${item.dateYmd}T12:00:00`) : '—'}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="font-medium text-slate-900 block text-xs">
                          {item.customerName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {item.customerMobileNo}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {item.kind === 'package' ? 'Package' : 'Regular'}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap line-through">
                        {item.oldReceiptNo}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold text-naturals-700 whitespace-nowrap">
                        {item.newReceiptNo}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                disabled={isRenumbering}
                onClick={() => setIsRenumberModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRenumbering || renumberPlan.items.length === 0}
                onClick={async () => {
                  setIsRenumbering(true);
                  setRenumberError('');
                  try {
                    await onFixInvoiceNumbers(renumberPlan.items);
                    setIsRenumberModalOpen(false);
                  } catch (err) {
                    setRenumberError(
                      err instanceof Error
                        ? err.message
                        : 'Unable to update invoice numbers.'
                    );
                  } finally {
                    setIsRenumbering(false);
                  }
                }}
                className="px-5 py-2 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                {isRenumbering
                  ? 'Updating...'
                  : `Update ${renumberPlan.items.length} ${
                      renumberPlan.items.length === 1 ? 'Invoice' : 'Invoices'
                    }`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
