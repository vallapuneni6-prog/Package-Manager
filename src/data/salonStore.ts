import { RegularInvoice, SalonBranch, SoldPackage, SoldServiceItem } from '../types/salon';
import type { ThermalInvoiceData } from '../utils/thermalInvoicePdf';

export const DEFAULT_BRANCH_ID = 'madinaguda';
export const DEFAULT_BRANCH_NAME = 'Main Salon Branch';

export function makeBranchId(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/^naturals[\s·\-]+/i, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || `branch_${Date.now()}`;
}

export function makeBranchCustomerId(branchId: string, mobileNo: string): string {
  const cleanBranch = branchId.replace(/[^a-zA-Z0-9_-]/g, '_') || DEFAULT_BRANCH_ID;
  return `${cleanBranch}_${normalizeMobile(mobileNo)}`;
}

export interface ImportedPackageInput {
  receiptNo?: string;
  branchName?: string;
  customerName: string;
  customerMobileNo: string;
  packageValue: number;
  serviceValue: number;
  services: SoldServiceItem[];
  assignedAt: string;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatPackagePayGetLabel(
  packageValue: number,
  serviceValue: number
): string {
  return `Pay ${formatCurrency(packageValue)} Get ${formatCurrency(serviceValue)}`;
}

export function getTodayDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDateShort(dateInput: string): string {
  if (!dateInput) return '—';
  const trimmed = dateInput.trim();

  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const [, yyyy, mm, dd] = ymdMatch;
    return `${dd}-${mm}-${yyyy.slice(-2)}`;
  }

  const dmyShortMatch = /^(\d{2})[-/](\d{2})[-/](\d{2})$/.exec(trimmed);
  if (dmyShortMatch) {
    const [, dd, mm, yy] = dmyShortMatch;
    return `${dd}-${mm}-${yy}`;
  }

  const dmyFullMatch = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(trimmed);
  if (dmyFullMatch) {
    const [, dd, mm, yyyy] = dmyFullMatch;
    return `${dd}-${mm}-${yyyy.slice(-2)}`;
  }

  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}-${mm}-${yy}`;
}

export function parseDateToYmd(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const ymdMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (ymdMatch) {
    const yyyy = Number(ymdMatch[1]);
    const mm = Number(ymdMatch[2]);
    const dd = Number(ymdMatch[3]);
    const check = new Date(yyyy, mm - 1, dd);
    if (
      check.getFullYear() === yyyy &&
      check.getMonth() === mm - 1 &&
      check.getDate() === dd
    ) {
      return `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
    return null;
  }

  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const dd = Number(dmyMatch[1]);
    const mm = Number(dmyMatch[2]);
    const rawYear = dmyMatch[3];
    const yyyy =
      rawYear.length === 2
        ? (Number(rawYear) >= 70 ? 1900 : 2000) + Number(rawYear)
        : Number(rawYear);
    const check = new Date(yyyy, mm - 1, dd);
    if (
      check.getFullYear() === yyyy &&
      check.getMonth() === mm - 1 &&
      check.getDate() === dd
    ) {
      return `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const yyyy = parsed.getFullYear();
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function normalizeMobile(input: string): string {
  return input.replace(/\D/g, '').slice(0, 10);
}

export function sumServicesTotal(services: SoldServiceItem[]): number {
  return services.reduce(
    (acc, s) => acc + (Number.isFinite(s.priceInclGst) ? s.priceInclGst : 0),
    0
  );
}

export function getSoldPackageServicesUsed(pkg: SoldPackage): number {
  if (typeof pkg.servicesUsedTotal === 'number' && Number.isFinite(pkg.servicesUsedTotal)) {
    return pkg.servicesUsedTotal;
  }
  return sumServicesTotal(pkg.services);
}

export function normalizeBranchCode(prefix?: string): string {
  return (prefix || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function getNextReceiptNo(
  existingRecords: { receiptNo: string }[],
  prefix = 'SLN'
): string {
  const cleanPrefix = normalizeBranchCode(prefix) || 'SLN';
  const pattern = new RegExp(`^${cleanPrefix}-(\\d+)$`, 'i');
  let maxNum = 1000;
  for (const rec of existingRecords) {
    const match = pattern.exec(rec.receiptNo.trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  return `${cleanPrefix}-${maxNum + 1}`;
}

export function resolveStaffTag(
  explicitName: string | undefined,
  uid: string | undefined,
  managers: { authUid?: string; name: string }[] = [],
  owners: { authUid?: string; name: string }[] = []
): string {
  if (explicitName && explicitName.trim()) {
    return explicitName.trim();
  }
  if (uid) {
    const matchedOwner = owners.find((o) => o.authUid === uid);
    if (matchedOwner) return matchedOwner.name;
    const matchedManager = managers.find((m) => m.authUid === uid);
    if (matchedManager) return matchedManager.name;
    return 'Owner / Staff';
  }
  return '—';
}

export function extractIdTimestampMs(id?: string): number {
  if (!id) return 0;
  const match = /^[a-z]+_(\d{10,15})(?:_|$)/i.exec(id);
  if (!match) return 0;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : 0;
}

export function extractReceiptNumericSuffix(receiptNo?: string): number {
  if (!receiptNo) return 0;
  const match = /(\d+)\s*$/.exec(receiptNo.trim());
  if (!match) return 0;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : 0;
}

export function buildTimestampForDate(dateInput?: string): string {
  const now = new Date();
  const ymd = dateInput ? parseDateToYmd(dateInput) : null;
  if (!ymd) return now.toISOString();
  const [yyyy, mm, dd] = ymd.split('-').map(Number);
  const combined = new Date(
    yyyy,
    mm - 1,
    dd,
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    now.getMilliseconds()
  );
  return Number.isNaN(combined.getTime()) ? now.toISOString() : combined.toISOString();
}

export function getSoldPackageSortTimestampMs(pkg: SoldPackage): number {
  const assignedMs = new Date(pkg.assignedAt).getTime() || 0;
  const idMs = extractIdTimestampMs(pkg.id);
  // Legacy records assigned with noon placeholder share identical timestamps per day;
  // use the real creation epoch encoded in the document ID when it falls on the same date.
  if (idMs > 0 && assignedMs > 0) {
    const assignedYmd = parseDateToYmd(pkg.assignedAt);
    const idYmd = parseDateToYmd(new Date(idMs).toISOString());
    if (assignedYmd && idYmd && assignedYmd === idYmd) {
      return idMs;
    }
  }
  return assignedMs || idMs || (pkg.updatedAt ? new Date(pkg.updatedAt).getTime() || 0 : 0);
}

export function compareSoldPackagesNewestFirst(a: SoldPackage, b: SoldPackage): number {
  const dateA = parseDateToYmd(a.assignedAt) || '';
  const dateB = parseDateToYmd(b.assignedAt) || '';
  if (dateA !== dateB) return dateB.localeCompare(dateA);

  const timeA = getSoldPackageSortTimestampMs(a);
  const timeB = getSoldPackageSortTimestampMs(b);
  if (timeA !== timeB) return timeB - timeA;

  const idMsDiff = extractIdTimestampMs(b.id) - extractIdTimestampMs(a.id);
  if (idMsDiff !== 0) return idMsDiff;

  const receiptDiff =
    extractReceiptNumericSuffix(b.receiptNo) - extractReceiptNumericSuffix(a.receiptNo);
  if (receiptDiff !== 0) return receiptDiff;

  const updA = a.updatedAt ? new Date(a.updatedAt).getTime() || 0 : 0;
  const updB = b.updatedAt ? new Date(b.updatedAt).getTime() || 0 : 0;
  if (updA !== updB) return updB - updA;

  return (b.id || '').localeCompare(a.id || '');
}

export function compareRegularInvoicesNewestFirst(
  a: RegularInvoice,
  b: RegularInvoice
): number {
  const dateA = parseDateToYmd(a.date || a.createdAt) || '';
  const dateB = parseDateToYmd(b.date || b.createdAt) || '';
  if (dateA !== dateB) return dateB.localeCompare(dateA);

  const timeA = new Date(a.createdAt).getTime() || extractIdTimestampMs(a.id);
  const timeB = new Date(b.createdAt).getTime() || extractIdTimestampMs(b.id);
  if (timeA !== timeB) return timeB - timeA;

  const idMsDiff = extractIdTimestampMs(b.id) - extractIdTimestampMs(a.id);
  if (idMsDiff !== 0) return idMsDiff;

  const receiptDiff =
    extractReceiptNumericSuffix(b.receiptNo) - extractReceiptNumericSuffix(a.receiptNo);
  if (receiptDiff !== 0) return receiptDiff;

  const updA = a.updatedAt ? new Date(a.updatedAt).getTime() || 0 : 0;
  const updB = b.updatedAt ? new Date(b.updatedAt).getTime() || 0 : 0;
  if (updA !== updB) return updB - updA;

  return (b.id || '').localeCompare(a.id || '');
}

export interface InvoiceRenumberPlanItem {
  id: string;
  kind: 'package' | 'regular';
  branchId: string;
  branchName: string;
  branchCode: string;
  customerName: string;
  customerMobileNo: string;
  dateYmd: string;
  oldReceiptNo: string;
  newReceiptNo: string;
  sortTimeMs: number;
}

export function computeInvoiceRenumberPlan(
  branches: SalonBranch[],
  soldPackages: SoldPackage[],
  regularInvoices: RegularInvoice[]
): {
  items: InvoiceRenumberPlanItem[];
  missingCodeBranches: SalonBranch[];
} {
  const missingCodeBranches: SalonBranch[] = [];
  const items: InvoiceRenumberPlanItem[] = [];

  for (const branch of branches) {
    const code = normalizeBranchCode(branch.code);
    if (!code) {
      missingCodeBranches.push(branch);
      continue;
    }

    const pattern = new RegExp(`^${code}-(\\d+)$`, 'i');
    const branchPackages = soldPackages.filter(
      (sp) => (sp.branchId || DEFAULT_BRANCH_ID) === branch.id
    );
    const branchRegulars = regularInvoices.filter(
      (ri) => (ri.branchId || DEFAULT_BRANCH_ID) === branch.id
    );

    let maxNum = 1000;
    const mismatched: {
      id: string;
      kind: 'package' | 'regular';
      customerName: string;
      customerMobileNo: string;
      dateYmd: string;
      oldReceiptNo: string;
      sortTimeMs: number;
    }[] = [];

    for (const sp of branchPackages) {
      const rno = (sp.receiptNo || '').trim();
      const match = pattern.exec(rno);
      if (match) {
        const n = Number(match[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      } else {
        mismatched.push({
          id: sp.id,
          kind: 'package',
          customerName: sp.customerName,
          customerMobileNo: sp.customerMobileNo,
          dateYmd: parseDateToYmd(sp.assignedAt) || '',
          oldReceiptNo: rno || '—',
          sortTimeMs: getSoldPackageSortTimestampMs(sp),
        });
      }
    }

    for (const ri of branchRegulars) {
      const rno = (ri.receiptNo || '').trim();
      const match = pattern.exec(rno);
      if (match) {
        const n = Number(match[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      } else {
        mismatched.push({
          id: ri.id,
          kind: 'regular',
          customerName: ri.customerName,
          customerMobileNo: ri.customerMobileNo,
          dateYmd: parseDateToYmd(ri.date || ri.createdAt) || '',
          oldReceiptNo: rno || '—',
          sortTimeMs: new Date(ri.createdAt).getTime() || extractIdTimestampMs(ri.id),
        });
      }
    }

    mismatched.sort((a, b) => {
      if (a.dateYmd !== b.dateYmd) return a.dateYmd.localeCompare(b.dateYmd);
      if (a.sortTimeMs !== b.sortTimeMs) return a.sortTimeMs - b.sortTimeMs;
      const idMsDiff = extractIdTimestampMs(a.id) - extractIdTimestampMs(b.id);
      if (idMsDiff !== 0) return idMsDiff;
      return a.id.localeCompare(b.id);
    });

    for (const entry of mismatched) {
      maxNum += 1;
      items.push({
        ...entry,
        branchId: branch.id,
        branchName: branch.name,
        branchCode: code,
        newReceiptNo: `${code}-${maxNum}`,
      });
    }
  }

  return { items, missingCodeBranches };
}

/**
 * Returns true when a service entry is the initial service recorded while
 * assigning a new package (so it should count toward Total Service Value
 * without double-counting an invoice separate from the new package count).
 */
export function isInitialPackageService(srv: {
  serviceName?: string;
  invoice?: { actionType?: 'assigned' | 'updated' };
}): boolean {
  if (srv.invoice?.actionType === 'assigned') return true;
  if (srv.invoice?.actionType === 'updated') return false;
  return /^initial services/i.test((srv.serviceName || '').trim());
}

export function formatTimeShort(isoOrTimestamp?: string): string {
  if (!isoOrTimestamp) return '';
  const d = new Date(isoOrTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export interface PackageInvoiceRow {
  rowId: string;
  kind: 'new' | 'used';
  pkg: SoldPackage;
  service?: SoldServiceItem;
  allServices?: SoldServiceItem[];
  dateYmd: string;
  sortTimeMs: number;
  timeDisplayIso?: string;
  amount: number;
  receiptNo: string;
}

export function getServiceEntrySortTimestampMs(
  srv: SoldServiceItem,
  dateYmd: string
): number {
  const createdMs = new Date(srv.createdAt || srv.invoice?.savedAt || '').getTime() || 0;
  const idMs = extractIdTimestampMs(srv.id);
  if (createdMs > 0) return createdMs;
  if (idMs > 0) return idMs;
  if (dateYmd) return new Date(`${dateYmd}T12:00:00`).getTime() || 0;
  return 0;
}

export function comparePackageInvoiceRowsNewestFirst(
  a: PackageInvoiceRow,
  b: PackageInvoiceRow
): number {
  if (a.dateYmd !== b.dateYmd) return b.dateYmd.localeCompare(a.dateYmd);

  if (a.sortTimeMs !== b.sortTimeMs) return b.sortTimeMs - a.sortTimeMs;

  const idA = a.kind === 'used' && a.service ? a.service.id : a.pkg.id;
  const idB = b.kind === 'used' && b.service ? b.service.id : b.pkg.id;
  const idMsDiff = extractIdTimestampMs(idB) - extractIdTimestampMs(idA);
  if (idMsDiff !== 0) return idMsDiff;

  const receiptDiff =
    extractReceiptNumericSuffix(b.receiptNo) - extractReceiptNumericSuffix(a.receiptNo);
  if (receiptDiff !== 0) return receiptDiff;

  // Tie-breaker: used redemption comes after (newer than) its own package assignment
  if (a.pkg.id === b.pkg.id && a.kind !== b.kind) {
    return a.kind === 'used' ? -1 : 1;
  }

  return b.rowId.localeCompare(a.rowId);
}

export function buildPackageServiceInvoicePreview(
  soldPackage: SoldPackage,
  srv: SoldServiceItem,
  allServices: SoldServiceItem[] = [],
  branchDetails?: SalonBranch,
  recordedBy?: string
): ThermalInvoiceData & { savedAt?: string; recordedBy?: string } {
  const cleanRecordedBy =
    recordedBy && recordedBy !== '—' ? recordedBy : undefined;

  if (srv.invoice) {
    return {
      ...srv.invoice,
      receiptNo: soldPackage.receiptNo || srv.invoice.receiptNo,
      branchLogoDataUrl: branchDetails?.logoDataUrl,
      recordedBy: cleanRecordedBy,
    };
  }

  // Reconstruct running totals from the ordered service list for legacy records
  const ordered = [...allServices].sort((a, b) => {
    const dA = parseDateToYmd(a.date || a.createdAt || soldPackage.assignedAt) || '';
    const dB = parseDateToYmd(b.date || b.createdAt || soldPackage.assignedAt) || '';
    if (dA !== dB) return dA.localeCompare(dB);
    return getServiceEntrySortTimestampMs(a, dA) - getServiceEntrySortTimestampMs(b, dB);
  });

  let runningUsed = 0;
  let previousBalance = soldPackage.serviceValue;
  let nextUsed = Number(srv.priceInclGst) || 0;
  let nextBalance = soldPackage.serviceValue - nextUsed;
  let matched = false;

  for (const item of ordered) {
    const amt = Number.isFinite(item.priceInclGst) ? item.priceInclGst : 0;
    if (item.id === srv.id) {
      previousBalance = soldPackage.serviceValue - runningUsed;
      nextUsed = runningUsed + amt;
      nextBalance = soldPackage.serviceValue - nextUsed;
      matched = true;
      break;
    }
    runningUsed += amt;
  }

  if (!matched) {
    const totalUsed = getSoldPackageServicesUsed(soldPackage);
    const amt = Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0;
    nextUsed = totalUsed;
    nextBalance = soldPackage.serviceValue - totalUsed;
    previousBalance = nextBalance + amt;
  }

  const dateYmd =
    (srv.date ? parseDateToYmd(srv.date) : null) ||
    parseDateToYmd(soldPackage.assignedAt) ||
    getTodayDateInputValue();

  return {
    customerName: soldPackage.customerName,
    customerMobileNo: soldPackage.customerMobileNo,
    receiptNo: soldPackage.receiptNo,
    packageName: formatPackagePayGetLabel(
      soldPackage.packageValue,
      soldPackage.serviceValue
    ),
    previousBalance,
    servicesValueUsed: nextUsed,
    balanceServicesValue: nextBalance,
    latestServiceAmount: Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0,
    date: dateYmd,
    actionType: isInitialPackageService(srv) ? 'assigned' : 'updated',
    branchId: soldPackage.branchId || branchDetails?.id,
    branchName: soldPackage.branchName || branchDetails?.name,
    branchAddress: branchDetails?.address,
    branchPhone: branchDetails?.phone,
    branchGstin: branchDetails?.gstin,
    branchLogoDataUrl: branchDetails?.logoDataUrl,
    savedAt: srv.createdAt,
    recordedBy: cleanRecordedBy,
  };
}
