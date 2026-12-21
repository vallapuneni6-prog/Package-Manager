import { SoldPackage, SoldServiceItem } from '../types/salon';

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

export function getNextReceiptNo(
  existingRecords: { receiptNo: string }[],
  prefix = 'SLN'
): string {
  const cleanPrefix = (prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'SLN').slice(0, 8);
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
