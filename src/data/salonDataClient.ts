import { USE_LOCAL_MOCK_DATA } from './dataMode';
import * as firestoreStore from './firestoreSalonStore';
import * as localStore from './localMockStore';

export type {
  BranchRef,
  OwnerPackageServiceDraft,
  OwnerUpdateRegularInvoiceInput,
  OwnerUpdateSoldPackageInput,
  StaffAccessResolution,
} from './firestoreSalonStore';

export const resolveStaffAccess = (
  user:
    | Parameters<typeof firestoreStore.resolveStaffAccess>[0]
    | { email?: string | null; username?: string | null }
) =>
  USE_LOCAL_MOCK_DATA
    ? localStore.resolveStaffAccess(user)
    : firestoreStore.resolveStaffAccess(
        user as Parameters<typeof firestoreStore.resolveStaffAccess>[0]
      );

export const subscribeBranches = USE_LOCAL_MOCK_DATA
  ? localStore.subscribeBranches
  : firestoreStore.subscribeBranches;

export const subscribeBranchById = USE_LOCAL_MOCK_DATA
  ? localStore.subscribeBranchById
  : firestoreStore.subscribeBranchById;

export const subscribeSoldPackages = USE_LOCAL_MOCK_DATA
  ? localStore.subscribeSoldPackages
  : firestoreStore.subscribeSoldPackages;

export const subscribeCustomers = USE_LOCAL_MOCK_DATA
  ? localStore.subscribeCustomers
  : firestoreStore.subscribeCustomers;

export const subscribePackages = USE_LOCAL_MOCK_DATA
  ? localStore.subscribePackages
  : firestoreStore.subscribePackages;

export const subscribeManagers = USE_LOCAL_MOCK_DATA
  ? localStore.subscribeManagers
  : firestoreStore.subscribeManagers;

export const subscribeOwners = USE_LOCAL_MOCK_DATA
  ? localStore.subscribeOwners
  : firestoreStore.subscribeOwners;

export const fetchSoldPackageServices = USE_LOCAL_MOCK_DATA
  ? localStore.fetchSoldPackageServices
  : firestoreStore.fetchSoldPackageServices;

export const fetchSoldPackagesWithServices = USE_LOCAL_MOCK_DATA
  ? localStore.fetchSoldPackagesWithServices
  : firestoreStore.fetchSoldPackagesWithServices;

export const createBranchInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.createBranchInFirestore
  : firestoreStore.createBranchInFirestore;

export const updateBranchInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.updateBranchInFirestore
  : firestoreStore.updateBranchInFirestore;

export const deleteBranchInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.deleteBranchInFirestore
  : firestoreStore.deleteBranchInFirestore;

export const createManagerInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.createManagerInFirestore
  : firestoreStore.createManagerInFirestore;

export const updateManagerBranchInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.updateManagerBranchInFirestore
  : firestoreStore.updateManagerBranchInFirestore;

export const createOwnerInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.createOwnerInFirestore
  : firestoreStore.createOwnerInFirestore;

export const deleteOwnerInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.deleteOwnerInFirestore
  : firestoreStore.deleteOwnerInFirestore;

export const quickAssignPackageInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.quickAssignPackageInFirestore
  : firestoreStore.quickAssignPackageInFirestore;

export const updateSoldPackageServiceInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.updateSoldPackageServiceInFirestore
  : firestoreStore.updateSoldPackageServiceInFirestore;

export const importSoldPackagesInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.importSoldPackagesInFirestore
  : firestoreStore.importSoldPackagesInFirestore;

export const updateSoldPackageByOwnerInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.updateSoldPackageByOwnerInFirestore
  : firestoreStore.updateSoldPackageByOwnerInFirestore;

export const assignLegacyRecordsToBranchInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.assignLegacyRecordsToBranchInFirestore
  : firestoreStore.assignLegacyRecordsToBranchInFirestore;

export const applyInvoiceRenumberPlanInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.applyInvoiceRenumberPlanInFirestore
  : firestoreStore.applyInvoiceRenumberPlanInFirestore;

export const deleteSoldPackageInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.deleteSoldPackageInFirestore
  : firestoreStore.deleteSoldPackageInFirestore;

export const subscribeRegularInvoices = USE_LOCAL_MOCK_DATA
  ? localStore.subscribeRegularInvoices
  : firestoreStore.subscribeRegularInvoices;

export const createRegularInvoiceInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.createRegularInvoiceInFirestore
  : firestoreStore.createRegularInvoiceInFirestore;

export const updateRegularInvoiceInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.updateRegularInvoiceInFirestore
  : firestoreStore.updateRegularInvoiceInFirestore;

export const deleteRegularInvoiceInFirestore = USE_LOCAL_MOCK_DATA
  ? localStore.deleteRegularInvoiceInFirestore
  : firestoreStore.deleteRegularInvoiceInFirestore;
