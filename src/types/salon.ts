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
  createdAt: string;
  createdBy?: string;
}

export interface ManagerAccount {
  id: string;
  name: string;
  mobileNo: string;
  email: string;
  authUid?: string;
  passcodeHash?: string;
  createdAt: string;
  createdBy?: string;
}

export interface OwnerAccount {
  id: string;
  name: string;
  mobileNo: string;
  email: string;
  authUid?: string;
  passcodeHash?: string;
  createdAt: string;
  createdBy?: string;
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
}

export interface SoldPackage {
  id: string;
  receiptNo: string;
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

export type UserRole = 'manager' | 'owner';

export interface ManagerSession {
  uid: string;
  email: string;
  name: string;
  branch: string;
  role: UserRole;
  isOwnerAccount: boolean;
  loggedInAt: string;
}

export interface SalonDatabaseState {
  packages: PackageTemplate[];
  customers: Customer[];
  managers: ManagerAccount[];
  owners: OwnerAccount[];
  soldPackages: SoldPackage[];
}

export type OwnerSidebarTab = 'dashboard' | 'managers' | 'owners';
