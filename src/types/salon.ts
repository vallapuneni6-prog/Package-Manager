export interface SalonBranch {
  id: string;
  name: string;
  code?: string;
  address?: string;
  phone?: string;
  gstin?: string;
  logoDataUrl?: string;
  createdAt: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PackageTemplate {
  id: string;
  code: string;
  packageValue: number; // Amount collected from customer
  serviceValue: number; // Worth of services offered
  createdAt: string;
  createdBy?: string;
}

export interface Customer {
  id: string;
  mobileNo: string;
  name: string;
  branchId?: string;
  branchName?: string;
  createdAt: string;
  createdBy?: string;
}

export interface ManagerAccount {
  id: string;
  name: string;
  mobileNo: string;
  username: string;
  email: string;
  branchId?: string;
  branchName?: string;
  authUid?: string;
  passcodeHash?: string;
  createdAt: string;
  createdBy?: string;
}

export interface OwnerAccount {
  id: string;
  name: string;
  mobileNo: string;
  username: string;
  email: string;
  authUid?: string;
  passcodeHash?: string;
  createdAt: string;
  createdBy?: string;
}

export interface ThermalInvoiceRecord {
  customerName: string;
  customerMobileNo: string;
  receiptNo: string;
  packageName: string;
  previousBalance: number;
  servicesValueUsed: number;
  balanceServicesValue: number;
  latestServiceAmount: number;
  date: string;
  actionType: 'assigned' | 'updated';
  branchId?: string;
  branchName?: string;
  branchAddress?: string;
  branchPhone?: string;
  branchGstin?: string;
  savedAt: string;
}

export interface SoldServiceItem {
  id: string;
  serviceName: string;
  priceInclGst: number;
  date?: string;
  createdAt?: string;
  createdBy?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: string;
  invoice?: ThermalInvoiceRecord;
}

export interface SoldPackage {
  id: string;
  receiptNo: string;
  branchId?: string;
  branchName?: string;
  customerId: string;
  customerMobileNo: string;
  customerName: string;
  packageId: string;
  packageValue: number;
  serviceValue: number;
  servicesUsedTotal: number;
  servicesCount: number;
  services: SoldServiceItem[];
  assignedAt: string;
  createdBy?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: string;
}

export interface RegularInvoice {
  id: string;
  receiptNo: string;
  branchId?: string;
  branchName?: string;
  customerId: string;
  customerMobileNo: string;
  customerName: string;
  serviceValue: number;
  date: string; // YYYY-MM-DD
  createdAt: string;
  createdBy: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: string;
}

export type UserRole = 'manager' | 'owner';

export interface ManagerSession {
  uid: string;
  username: string;
  email: string;
  name: string;
  branchId: string;
  branch: string;
  branchCode?: string;
  branchAddress?: string;
  branchPhone?: string;
  branchGstin?: string;
  branchLogoDataUrl?: string;
  role: UserRole;
  isOwnerAccount: boolean;
  canCrud?: boolean;
  loggedInAt: string;
}

export interface SalonDatabaseState {
  branches: SalonBranch[];
  packages: PackageTemplate[];
  customers: Customer[];
  managers: ManagerAccount[];
  owners: OwnerAccount[];
  soldPackages: SoldPackage[];
  regularInvoices: RegularInvoice[];
}

export type OwnerSidebarTab =
  | 'dashboard'
  | 'invoice-history'
  | 'regular-bills'
  | 'customer-performance'
  | 'branches'
  | 'managers'
  | 'owners';
