import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  auth,
  CRUD_OWNER_USERNAME,
  db,
  emailToManagerId,
  emailToUsername,
  handleFirestoreError,
  hashPasscode,
  isValidUsername,
  normalizeUsername,
  OperationType,
  OWNER_EMAIL,
  provisionEmailPasswordAccount,
  SUPER_OWNER_EMAIL,
  SUPER_OWNER_USERNAME,
  usernameToAuthEmail,
} from '../firebase';
import {
  Customer,
  ManagerAccount,
  OwnerAccount,
  PackageTemplate,
  RegularInvoice,
  SalonBranch,
  SoldPackage,
  SoldServiceItem,
} from '../types/salon';
import {
  buildTimestampForDate,
  compareRegularInvoicesNewestFirst,
  compareSoldPackagesNewestFirst,
  DEFAULT_BRANCH_ID,
  DEFAULT_BRANCH_NAME,
  formatDateShort,
  formatPackagePayGetLabel,
  getNextReceiptNo,
  ImportedPackageInput,
  InvoiceRenumberPlanItem,
  makeBranchCustomerId,
  makeBranchId,
  normalizeBranchCode,
  normalizeMobile,
  parseDateToYmd,
  sumServicesTotal,
} from './salonStore';

const SUBSCRIPTION_LIMIT = 500;
const MAX_BATCH_OPS = 380;
// Firestore limits get/exists/existsAfter calls to 20 per multi-document batch.
// Keep each batch <= 14 existsAfter calls (2 per soldPackage + 1 per service) so
// multi-row CSV/JSON imports never hit PERMISSION_DENIED from rule-check limits.
const MAX_BATCH_ACCESS_CALLS = 14;

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function resolveActorName(actorName?: string): string {
  const cleaned = (
    actorName ||
    auth.currentUser?.displayName ||
    auth.currentUser?.email ||
    'Staff'
  ).trim();
  return (cleaned || 'Staff').slice(0, 120);
}

function sanitizeFirestoreId(raw: string | undefined, fallback = DEFAULT_BRANCH_ID): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || fallback;
}

export interface BranchRef {
  id: string;
  name: string;
  code?: string;
  address?: string;
  phone?: string;
  gstin?: string;
}

export interface StaffAccessResolution {
  isAuthorized: boolean;
  isOwner: boolean;
  isSuperOwner: boolean;
  isCrudOwner: boolean;
  isManager: boolean;
  ownerAccount: OwnerAccount | null;
  managerAccount: ManagerAccount | null;
  branchId: string;
  branchName: string;
  branchDetails: SalonBranch | null;
}

export async function resolveStaffAccess(user: User): Promise<StaffAccessResolution> {
  const cleanEmail = (user.email ?? '').trim().toLowerCase();
  if (!cleanEmail) {
    return {
      isAuthorized: false,
      isOwner: false,
      isSuperOwner: false,
      isCrudOwner: false,
      isManager: false,
      ownerAccount: null,
      managerAccount: null,
      branchId: DEFAULT_BRANCH_ID,
      branchName: DEFAULT_BRANCH_NAME,
      branchDetails: null,
    };
  }

  const isPasswordProvider = user.providerData.some(
    (p) => p.providerId === 'password'
  );
  const cleanUsername = emailToUsername(cleanEmail);
  const accountKey = emailToManagerId(cleanEmail);
  const isCrudOwnerEmail =
    cleanEmail === OWNER_EMAIL || cleanUsername === CRUD_OWNER_USERNAME;
  const isSuperOwnerEmail =
    cleanEmail === SUPER_OWNER_EMAIL ||
    cleanUsername === SUPER_OWNER_USERNAME ||
    isCrudOwnerEmail;

  // 1. Check registered Owner accounts (/owners/{accountKey})
  const ownerPath = `owners/${accountKey}`;
  try {
    const ownerSnap = await getDoc(doc(db, 'owners', accountKey));
    if (ownerSnap.exists()) {
      const raw = ownerSnap.data() as Partial<OwnerAccount> & { email: string };
      const data: OwnerAccount = {
        ...(raw as OwnerAccount),
        username: raw.username ? normalizeUsername(raw.username) : emailToUsername(raw.email || ownerSnap.id),
      };
      if (user.emailVerified || (isPasswordProvider && data.authUid === user.uid)) {
        return {
          isAuthorized: true,
          isOwner: true,
          isSuperOwner: isSuperOwnerEmail,
          isCrudOwner: isCrudOwnerEmail,
          isManager: true,
          ownerAccount: data,
          managerAccount: null,
          branchId: DEFAULT_BRANCH_ID,
          branchName: 'All Branches',
          branchDetails: null,
        };
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, ownerPath);
  }

  // 2. Bootstrapped owner emails (vallapuneni@live.com and vallapuneni6@gmail.com)
  if (user.emailVerified && (cleanEmail === OWNER_EMAIL || cleanEmail === SUPER_OWNER_EMAIL)) {
    return {
      isAuthorized: true,
      isOwner: true,
      isSuperOwner: isSuperOwnerEmail,
      isCrudOwner: isCrudOwnerEmail,
      isManager: true,
      ownerAccount: null,
      managerAccount: null,
      branchId: DEFAULT_BRANCH_ID,
      branchName: 'All Branches',
      branchDetails: null,
    };
  }

  // 3. Legacy admins collection (verified users)
  if (user.emailVerified) {
    const adminPath = `admins/${user.uid}`;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      if (adminSnap.exists()) {
        return {
          isAuthorized: true,
          isOwner: true,
          isSuperOwner: isSuperOwnerEmail,
          isCrudOwner: isCrudOwnerEmail,
          isManager: true,
          ownerAccount: null,
          managerAccount: null,
          branchId: DEFAULT_BRANCH_ID,
          branchName: 'All Branches',
          branchDetails: null,
        };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, adminPath);
    }
  }

  // 4. Registered Manager accounts (/managers/{accountKey})
  const managerPath = `managers/${accountKey}`;
  try {
    const mgrSnap = await getDoc(doc(db, 'managers', accountKey));
    if (mgrSnap.exists()) {
      const raw = mgrSnap.data() as Partial<ManagerAccount> & { email: string };
      const data: ManagerAccount = {
        ...(raw as ManagerAccount),
        username: raw.username ? normalizeUsername(raw.username) : emailToUsername(raw.email || mgrSnap.id),
      };
      if (user.emailVerified || (isPasswordProvider && data.authUid === user.uid)) {
        const resolvedBranchId = data.branchId?.trim() || DEFAULT_BRANCH_ID;
        let resolvedBranchName = data.branchName?.trim() || DEFAULT_BRANCH_NAME;
        let branchDetails: SalonBranch | null = null;
        try {
          const branchSnap = await getDoc(doc(db, 'branches', resolvedBranchId));
          if (branchSnap.exists()) {
            branchDetails = {
              ...(branchSnap.data() as SalonBranch),
              id: branchSnap.id,
            };
            resolvedBranchName = branchDetails.name || resolvedBranchName;
          }
        } catch {
          // Branch doc may not be created yet; fall back to manager doc fields
        }
        return {
          isAuthorized: true,
          isOwner: false,
          isSuperOwner: false,
          isCrudOwner: false,
          isManager: true,
          ownerAccount: null,
          managerAccount: data,
          branchId: resolvedBranchId,
          branchName: resolvedBranchName,
          branchDetails,
        };
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, managerPath);
  }

  return {
    isAuthorized: false,
    isOwner: false,
    isSuperOwner: false,
    isCrudOwner: false,
    isManager: false,
    ownerAccount: null,
    managerAccount: null,
    branchId: DEFAULT_BRANCH_ID,
    branchName: DEFAULT_BRANCH_NAME,
    branchDetails: null,
  };
}

export function subscribeBranches(
  onData: (items: SalonBranch[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'branches';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => ({
          ...(d.data() as SalonBranch),
          id: d.id,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError && err instanceof Error) {
          onError(err);
        } else {
          throw err;
        }
      }
    }
  );
}

export function subscribeBranchById(
  branchId: string,
  onData: (branch: SalonBranch | null) => void,
  onError?: (err: Error) => void
): () => void {
  const path = `branches/${branchId}`;
  return onSnapshot(
    doc(db, 'branches', branchId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData({
        ...(snapshot.data() as SalonBranch),
        id: snapshot.id,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        if (onError && err instanceof Error) {
          onError(err);
        } else {
          throw err;
        }
      }
    }
  );
}

async function resolveLiveBranchForBilling(
  branchId: string,
  fallback?: BranchRef
): Promise<{
  branchId: string;
  branchName: string;
  branchCode: string;
  branchAddress: string;
  branchPhone: string;
  branchGstin: string;
}> {
  const resolvedId = (branchId.trim() || DEFAULT_BRANCH_ID).slice(0, 120);
  let branchName = (fallback?.name?.trim() || DEFAULT_BRANCH_NAME).slice(0, 120);
  let branchCode = normalizeBranchCode(fallback?.code);
  let branchAddress = (fallback?.address?.trim() || '').slice(0, 300);
  let branchPhone = (fallback?.phone?.trim() || '').slice(0, 20);
  let branchGstin = (fallback?.gstin?.trim().toUpperCase() || '').slice(0, 30);

  let branchDocExists = false;
  try {
    const snap = await getDoc(doc(db, 'branches', resolvedId));
    if (snap.exists()) {
      branchDocExists = true;
      const live = snap.data() as SalonBranch;
      if (live.name?.trim()) branchName = live.name.trim().slice(0, 120);
      branchCode = normalizeBranchCode(live.code);
      branchAddress = (live.address?.trim() || branchAddress).slice(0, 300);
      branchPhone = (live.phone?.trim() || branchPhone).slice(0, 20);
      branchGstin = (live.gstin?.trim().toUpperCase() || branchGstin).slice(0, 30);
    }
  } catch {
    // Fall back to already-synced session/props branch details if offline
  }

  if (branchDocExists && !branchCode) {
    throw new Error(
      `Receipt code is not set for ${branchName}. Ask the owner to set the Receipt Code in Branches before generating invoices.`
    );
  }

  return {
    branchId: resolvedId,
    branchName,
    branchCode: branchCode || 'SLN',
    branchAddress,
    branchPhone,
    branchGstin,
  };
}

export function subscribeSoldPackages(
  onData: (items: SoldPackage[]) => void,
  onError?: (err: Error) => void,
  branchId?: string
): () => void {
  const path = 'soldPackages';
  // Avoid combining where() + orderBy() so no composite index is required
  const q = branchId
    ? query(
        collection(db, path),
        where('branchId', '==', branchId),
        limit(SUBSCRIPTION_LIMIT)
      )
    : query(
        collection(db, path),
        orderBy('assignedAt', 'desc'),
        limit(SUBSCRIPTION_LIMIT)
      );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SoldPackage[] = snapshot.docs.map((d) => {
        const data = d.data() as Omit<SoldPackage, 'services'> & {
          services?: SoldServiceItem[];
        };
        return {
          ...data,
          id: d.id,
          servicesUsedTotal: Number(data.servicesUsedTotal ?? 0),
          servicesCount: Number(data.servicesCount ?? 0),
          services: Array.isArray(data.services) ? data.services : [],
        };
      });
      rows.sort(compareSoldPackagesNewestFirst);
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError && err instanceof Error) {
          onError(err);
        } else {
          throw err;
        }
      }
    }
  );
}

export function subscribeCustomers(
  onData: (items: Customer[]) => void,
  onError?: (err: Error) => void,
  branchId?: string
): () => void {
  const path = 'customers';
  const q = branchId
    ? query(
        collection(db, path),
        where('branchId', '==', branchId),
        limit(SUBSCRIPTION_LIMIT)
      )
    : query(collection(db, path), limit(SUBSCRIPTION_LIMIT));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => ({
        ...(d.data() as Customer),
        id: d.id,
      }));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError && err instanceof Error) {
          onError(err);
        } else {
          throw err;
        }
      }
    }
  );
}

export function subscribePackages(
  onData: (items: PackageTemplate[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'packages';
  const q = query(collection(db, path), limit(SUBSCRIPTION_LIMIT));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => ({
        ...(d.data() as PackageTemplate),
        id: d.id,
      }));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError && err instanceof Error) {
          onError(err);
        } else {
          throw err;
        }
      }
    }
  );
}

export function subscribeManagers(
  onData: (items: ManagerAccount[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'managers';
  const q = query(
    collection(db, path),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => {
        const raw = d.data() as Partial<ManagerAccount> & { email: string };
        return {
          ...(raw as ManagerAccount),
          id: d.id,
          username: raw.username
            ? normalizeUsername(raw.username)
            : emailToUsername(raw.email || d.id),
        };
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError && err instanceof Error) {
          onError(err);
        } else {
          throw err;
        }
      }
    }
  );
}

export function subscribeOwners(
  onData: (items: OwnerAccount[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'owners';
  const q = query(
    collection(db, path),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => {
        const raw = d.data() as Partial<OwnerAccount> & { email: string };
        return {
          ...(raw as OwnerAccount),
          id: d.id,
          username: raw.username
            ? normalizeUsername(raw.username)
            : emailToUsername(raw.email || d.id),
        };
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError && err instanceof Error) {
          onError(err);
        } else {
          throw err;
        }
      }
    }
  );
}

export async function fetchSoldPackageServices(
  soldPackageId: string
): Promise<SoldServiceItem[]> {
  const path = `soldPackages/${soldPackageId}/services`;
  try {
    const q = query(
      collection(db, 'soldPackages', soldPackageId, 'services'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({
        ...(d.data() as SoldServiceItem),
        id: d.id,
      }))
      .sort((a, b) => (a.createdAt || a.date || '').localeCompare(b.createdAt || b.date || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchSoldPackagesWithServices(
  soldPackages: SoldPackage[]
): Promise<SoldPackage[]> {
  const populated = await Promise.all(
    soldPackages.map(async (sp) => {
      const services = await fetchSoldPackageServices(sp.id);
      return {
        ...sp,
        services,
      };
    })
  );
  return populated;
}

export async function createBranchInFirestore(payload: {
  id?: string;
  name: string;
  code?: string;
  address?: string;
  phone?: string;
  gstin?: string;
  logoDataUrl?: string;
}): Promise<SalonBranch> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const branchName = payload.name.trim().slice(0, 120);
  if (!branchName) {
    throw new Error('Enter a valid branch name.');
  }
  const branchId = (payload.id?.trim() || makeBranchId(branchName)).slice(0, 120);
  const path = `branches/${branchId}`;
  const cleanLogo = (payload.logoDataUrl || '').trim();
  if (cleanLogo.length > 120000) {
    throw new Error('Branch logo is too large. Please upload a simpler image.');
  }
  const docData: SalonBranch = {
    id: branchId,
    name: branchName,
    code: (payload.code?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || '').slice(0, 16),
    address: (payload.address?.trim() || '').slice(0, 300),
    phone: (payload.phone?.trim() || '').slice(0, 20),
    gstin: (payload.gstin?.trim().toUpperCase() || '').slice(0, 30),
    ...(cleanLogo ? { logoDataUrl: cleanLogo } : {}),
    createdAt: new Date().toISOString(),
    createdBy: uid,
  };

  try {
    await setDoc(doc(db, 'branches', branchId), docData);
    return docData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBranchInFirestore(
  branchId: string,
  payload: {
    name: string;
    code?: string;
    address?: string;
    phone?: string;
    gstin?: string;
    logoDataUrl?: string;
  }
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const branchName = payload.name.trim().slice(0, 120);
  if (!branchName) {
    throw new Error('Enter a valid branch name.');
  }
  const path = `branches/${branchId}`;
  const updatePayload: Record<string, string> = {
    name: branchName,
    code: (payload.code?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || '').slice(0, 16),
    address: (payload.address?.trim() || '').slice(0, 300),
    phone: (payload.phone?.trim() || '').slice(0, 20),
    gstin: (payload.gstin?.trim().toUpperCase() || '').slice(0, 30),
    updatedAt: new Date().toISOString(),
    updatedBy: uid,
  };
  if (payload.logoDataUrl !== undefined) {
    const cleanLogo = payload.logoDataUrl.trim();
    if (cleanLogo.length > 120000) {
      throw new Error('Branch logo is too large. Please upload a simpler image.');
    }
    updatePayload.logoDataUrl = cleanLogo;
  }
  try {
    await updateDoc(doc(db, 'branches', branchId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBranchInFirestore(branchId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  const path = `branches/${branchId}`;
  try {
    await deleteDoc(doc(db, 'branches', branchId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createManagerInFirestore(payload: {
  name: string;
  mobileNo: string;
  username: string;
  password: string;
  branchId?: string;
  branchName?: string;
}): Promise<ManagerAccount> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const cleanUsername = normalizeUsername(payload.username);
  if (!isValidUsername(cleanUsername)) {
    throw new Error('Username must be 3–32 characters using letters, numbers, _ or - only.');
  }
  const authEmail = usernameToAuthEmail(cleanUsername);
  const managerId = emailToManagerId(authEmail);
  const path = `managers/${managerId}`;
  const authUid = await provisionEmailPasswordAccount(authEmail, payload.password, 'manager');
  const passcodeHash = await hashPasscode(payload.password);
  const branchId = (payload.branchId?.trim() || DEFAULT_BRANCH_ID).slice(0, 120);
  const branchName = (payload.branchName?.trim() || DEFAULT_BRANCH_NAME).slice(0, 120);

  const docData: ManagerAccount & {
    authUid: string;
    passcodeHash: string;
    createdBy: string;
  } = {
    id: managerId,
    name: payload.name.trim(),
    mobileNo: normalizeMobile(payload.mobileNo),
    username: cleanUsername,
    email: authEmail,
    branchId,
    branchName,
    authUid,
    passcodeHash,
    createdAt: new Date().toISOString(),
    createdBy: uid,
  };

  try {
    await setDoc(doc(db, 'managers', managerId), docData);
    return docData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateManagerBranchInFirestore(
  managerId: string,
  branch: BranchRef
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  const path = `managers/${managerId}`;
  try {
    await updateDoc(doc(db, 'managers', managerId), {
      branchId: branch.id,
      branchName: branch.name.slice(0, 120),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createOwnerInFirestore(payload: {
  name: string;
  mobileNo: string;
  username: string;
  password: string;
}): Promise<OwnerAccount> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const cleanUsername = normalizeUsername(payload.username);
  if (!isValidUsername(cleanUsername)) {
    throw new Error('Username must be 3–32 characters using letters, numbers, _ or - only.');
  }
  const authEmail = usernameToAuthEmail(cleanUsername);
  const ownerId = emailToManagerId(authEmail);
  const path = `owners/${ownerId}`;
  const authUid = await provisionEmailPasswordAccount(authEmail, payload.password, 'owner');
  const passcodeHash = await hashPasscode(payload.password);

  const docData: OwnerAccount & {
    authUid: string;
    passcodeHash: string;
    createdBy: string;
  } = {
    id: ownerId,
    name: payload.name.trim(),
    mobileNo: normalizeMobile(payload.mobileNo),
    username: cleanUsername,
    email: authEmail,
    authUid,
    passcodeHash,
    createdAt: new Date().toISOString(),
    createdBy: uid,
  };

  try {
    await setDoc(doc(db, 'owners', ownerId), docData);
    return docData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteOwnerInFirestore(ownerId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  const path = `owners/${ownerId}`;
  try {
    await deleteDoc(doc(db, 'owners', ownerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function quickAssignPackageInFirestore(
  existingSoldPackages: SoldPackage[],
  payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
    actorName?: string;
    branch?: BranchRef;
    existingRegularInvoices?: RegularInvoice[];
  }
): Promise<{ receiptNo: string; soldId: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const liveBranch = await resolveLiveBranchForBilling(
    payload.branch?.id || DEFAULT_BRANCH_ID,
    payload.branch
  );
  const { branchId, branchName, branchCode } = liveBranch;

  const actorName = resolveActorName(payload.actorName);
  const normalizedMobile = normalizeMobile(payload.customerMobileNo);
  const customerId = makeBranchCustomerId(branchId, normalizedMobile);
  const cleanName = payload.customerName.trim();
  const pkgId = `pkg_${Math.round(payload.payAmount)}_${Math.round(payload.getAmount)}`;
  const soldId = makeId('sold');
  const branchSold = existingSoldPackages.filter(
    (sp) => (sp.branchId || DEFAULT_BRANCH_ID) === branchId
  );
  const branchRegular = (payload.existingRegularInvoices || []).filter(
    (ri) => (ri.branchId || DEFAULT_BRANCH_ID) === branchId
  );
  const receiptNo = getNextReceiptNo([...branchSold, ...branchRegular], branchCode);
  const nowIso = new Date().toISOString();
  const assignedAt = payload.date ? buildTimestampForDate(payload.date) : nowIso;

  const custRef = doc(db, 'customers', customerId);
  const pkgRef = doc(db, 'packages', pkgId);
  const soldRef = doc(db, 'soldPackages', soldId);

  let custSnapExists = false;
  let existingCustName = '';
  let pkgSnapExists = false;

  try {
    const [custSnap, pkgSnap] = await Promise.all([getDoc(custRef), getDoc(pkgRef)]);
    custSnapExists = custSnap.exists();
    if (custSnapExists) {
      existingCustName = String(custSnap.data()?.name ?? '');
    }
    pkgSnapExists = pkgSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `customers/${customerId}`);
  }

  const batch = writeBatch(db);

  if (!custSnapExists) {
    batch.set(custRef, {
      id: customerId,
      mobileNo: normalizedMobile,
      name: cleanName,
      branchId,
      branchName,
      createdAt: nowIso,
      createdBy: uid,
    });
  } else if (cleanName && cleanName !== existingCustName) {
    batch.update(custRef, { name: cleanName });
  }

  if (!pkgSnapExists) {
    batch.set(pkgRef, {
      id: pkgId,
      code: `Pay ${Math.round(payload.payAmount)} Get ${Math.round(payload.getAmount)}`,
      packageValue: payload.payAmount,
      serviceValue: payload.getAmount,
      createdAt: nowIso,
      createdBy: uid,
    });
  }

  const hasInitialService = payload.servicesValue > 0;
  batch.set(soldRef, {
    id: soldId,
    receiptNo,
    branchId,
    branchName,
    customerId,
    customerMobileNo: normalizedMobile,
    customerName: cleanName || existingCustName || 'Customer',
    packageId: pkgId,
    packageValue: payload.payAmount,
    serviceValue: payload.getAmount,
    servicesUsedTotal: payload.servicesValue,
    servicesCount: hasInitialService ? 1 : 0,
    assignedAt,
    createdBy: uid,
    createdByName: actorName,
    updatedBy: uid,
    updatedByName: actorName,
    updatedAt: nowIso,
  });

  if (hasInitialService) {
    const srvId = makeId('srv');
    const srvRef = doc(db, 'soldPackages', soldId, 'services', srvId);
    const invoiceSnapshot = {
      customerName: (cleanName || existingCustName || 'Customer').slice(0, 120),
      customerMobileNo: normalizedMobile,
      receiptNo: receiptNo.slice(0, 40),
      packageName: formatPackagePayGetLabel(
        payload.payAmount,
        payload.getAmount
      ).slice(0, 120),
      previousBalance: payload.getAmount,
      servicesValueUsed: payload.servicesValue,
      balanceServicesValue: payload.getAmount - payload.servicesValue,
      latestServiceAmount: payload.servicesValue,
      date: payload.date.slice(0, 20),
      actionType: 'assigned' as const,
      branchId: sanitizeFirestoreId(branchId),
      branchName: branchName.slice(0, 120),
      branchAddress: liveBranch.branchAddress.slice(0, 300),
      branchPhone: liveBranch.branchPhone.slice(0, 20),
      branchGstin: liveBranch.branchGstin.slice(0, 30),
      savedAt: nowIso,
    };
    batch.set(srvRef, {
      id: srvId,
      serviceName: 'Initial Services Availed',
      priceInclGst: payload.servicesValue,
      date: payload.date,
      createdAt: nowIso,
      createdBy: uid,
      createdByName: actorName,
      updatedBy: uid,
      updatedByName: actorName,
      updatedAt: nowIso,
      invoice: invoiceSnapshot,
    });
  }

  try {
    await batch.commit();
    return { receiptNo, soldId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `soldPackages/${soldId}`);
  }
}

export async function updateSoldPackageServiceInFirestore(
  soldPackageId: string,
  newServicesAmount: number,
  date: string,
  actorNameInput?: string,
  branchRef?: BranchRef
): Promise<{ previousBalance: number; nextUsed: number; nextBalance: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const actorName = resolveActorName(actorNameInput);
  const soldRef = doc(db, 'soldPackages', soldPackageId);
  const srvId = makeId('srv');
  const srvRef = doc(db, 'soldPackages', soldPackageId, 'services', srvId);
  const nowIso = new Date().toISOString();

  try {
    return await runTransaction(db, async (transaction) => {
      const soldSnap = await transaction.get(soldRef);
      if (!soldSnap.exists()) {
        throw new Error('Sold package record not found.');
      }

      const data = soldSnap.data() as SoldPackage;
      const serviceValue = Number(data.serviceValue ?? 0);
      const packageValue = Number(data.packageValue ?? 0);
      const currentUsed = Number(data.servicesUsedTotal ?? 0);
      const currentCount = Number(data.servicesCount ?? 0);

      const previousBalance = serviceValue - currentUsed;
      const nextUsed = currentUsed + newServicesAmount;
      const nextBalance = serviceValue - nextUsed;

      const resolvedBranchId = (
        branchRef?.id ||
        data.branchId ||
        DEFAULT_BRANCH_ID
      ).slice(0, 120);
      const resolvedBranchName = (
        branchRef?.name ||
        data.branchName ||
        DEFAULT_BRANCH_NAME
      ).slice(0, 120);

      const invoiceSnapshot = {
        customerName: (data.customerName || 'Customer').slice(0, 120),
        customerMobileNo: data.customerMobileNo,
        receiptNo: (data.receiptNo || '').slice(0, 40),
        packageName: formatPackagePayGetLabel(packageValue, serviceValue).slice(0, 120),
        previousBalance,
        servicesValueUsed: nextUsed,
        balanceServicesValue: nextBalance,
        latestServiceAmount: newServicesAmount,
        date: date.slice(0, 20),
        actionType: 'updated' as const,
        branchId: sanitizeFirestoreId(resolvedBranchId),
        branchName: resolvedBranchName,
        branchAddress: (branchRef?.address?.trim() || '').slice(0, 300),
        branchPhone: (branchRef?.phone?.trim() || '').slice(0, 20),
        branchGstin: (branchRef?.gstin?.trim().toUpperCase() || '').slice(0, 30),
        savedAt: nowIso,
      };

      transaction.update(soldRef, {
        servicesUsedTotal: nextUsed,
        servicesCount: currentCount + 1,
        updatedBy: uid,
        updatedByName: actorName,
        updatedAt: nowIso,
      });

      transaction.set(srvRef, {
        id: srvId,
        serviceName: `Service Visit (${formatDateShort(date)})`,
        priceInclGst: newServicesAmount,
        date,
        createdAt: nowIso,
        createdBy: uid,
        createdByName: actorName,
        updatedBy: uid,
        updatedByName: actorName,
        updatedAt: nowIso,
        invoice: invoiceSnapshot,
      });

      return { previousBalance, nextUsed, nextBalance };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `soldPackages/${soldPackageId}`);
  }
}

function resolveBranchForImport(
  rawBranchLabel: string | undefined,
  branches: SalonBranch[],
  defaultBranch: BranchRef
): BranchRef {
  const cleaned = (rawBranchLabel || '').trim().toLowerCase();
  if (!cleaned) return defaultBranch;
  const matched = branches.find(
    (b) =>
      b.id.toLowerCase() === cleaned ||
      b.name.toLowerCase() === cleaned ||
      (b.code && b.code.toLowerCase() === cleaned) ||
      b.name.toLowerCase().includes(cleaned)
  );
  if (matched) {
    return { id: matched.id, name: matched.name, code: matched.code };
  }
  return defaultBranch;
}

export async function importSoldPackagesInFirestore(
  existingCustomers: Customer[],
  existingPackages: PackageTemplate[],
  existingSoldPackages: SoldPackage[],
  items: ImportedPackageInput[],
  actorNameInput?: string,
  branches: SalonBranch[] = [],
  defaultBranch: BranchRef = { id: DEFAULT_BRANCH_ID, name: DEFAULT_BRANCH_NAME, code: 'SLN' },
  allowOverwrite = true
): Promise<{ importedCount: number; activeCount: number; closedCount: number; skippedCount: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  const actorName = resolveActorName(actorNameInput);

  const customerMap = new Map<string, Customer>();
  for (const c of existingCustomers) {
    const bId = c.branchId || DEFAULT_BRANCH_ID;
    customerMap.set(`${bId}__${c.mobileNo}`, c);
  }

  const packageMap = new Map<string, PackageTemplate>();
  for (const p of existingPackages) {
    packageMap.set(p.id, p);
  }

  const soldByReceiptMobile = new Map<string, SoldPackage>();
  const allKnownSold = [...existingSoldPackages];
  for (const sp of existingSoldPackages) {
    const bId = sp.branchId || DEFAULT_BRANCH_ID;
    soldByReceiptMobile.set(
      `${bId}__${sp.receiptNo.trim().toLowerCase()}__${sp.customerMobileNo}`,
      sp
    );
  }

  // Deduplicate rows with identical branch + receiptNo + mobileNo within the same file
  const resolvedItems = items.map((item) => ({
    item,
    branch: resolveBranchForImport(item.branchName, branches, defaultBranch),
  }));

  const dedupedItems: { item: ImportedPackageInput; branch: BranchRef }[] = [];
  const seenReceiptIndex = new Map<string, number>();
  for (const entry of resolvedItems) {
    const cleanMobile = normalizeMobile(entry.item.customerMobileNo);
    const cleanReceipt = entry.item.receiptNo?.trim().slice(0, 40);
    if (cleanReceipt) {
      const key = `${entry.branch.id}__${cleanReceipt.toLowerCase()}__${cleanMobile}`;
      const prevIdx = seenReceiptIndex.get(key);
      if (prevIdx !== undefined) {
        dedupedItems[prevIdx] = entry;
        continue;
      }
      seenReceiptIndex.set(key, dedupedItems.length);
    }
    dedupedItems.push(entry);
  }

  // Ensure Firestore existence check for customers & packages not in local state
  const missingCustomerKeys = Array.from(
    new Map(
      dedupedItems
        .map(({ item, branch }) => {
          const m = normalizeMobile(item.customerMobileNo);
          const key = `${branch.id}__${m}`;
          return [key, { branchId: branch.id, mobileNo: m }] as const;
        })
        .filter(([key, v]) => v.mobileNo.length === 10 && !customerMap.has(key))
    ).entries()
  );
  const missingPkgIds = Array.from(
    new Set(
      dedupedItems
        .map(({ item }) => `pkg_${Math.round(item.packageValue)}_${Math.round(item.serviceValue)}`)
        .filter((id) => !packageMap.has(id))
    )
  );

  try {
    await Promise.all([
      ...missingCustomerKeys.map(async ([key, { branchId, mobileNo }]) => {
        const custId = makeBranchCustomerId(branchId, mobileNo);
        const snap = await getDoc(doc(db, 'customers', custId));
        if (snap.exists()) {
          customerMap.set(key, snap.data() as Customer);
        }
      }),
      ...missingPkgIds.map(async (id) => {
        const snap = await getDoc(doc(db, 'packages', id));
        if (snap.exists()) {
          packageMap.set(id, snap.data() as PackageTemplate);
        }
      }),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'customers');
  }

  const latestCustomerNameByKey = new Map<string, string>();
  for (const { item, branch } of dedupedItems) {
    const m = normalizeMobile(item.customerMobileNo);
    const n = item.customerName.trim().slice(0, 120);
    if (m.length === 10 && n) {
      latestCustomerNameByKey.set(`${branch.id}__${m}`, n);
    }
  }
  const writtenCustomerKeys = new Set<string>();

  let activeCount = 0;
  let closedCount = 0;
  let importedCount = 0;
  let skippedCount = 0;

  let batch: WriteBatch = writeBatch(db);
  let opCount = 0;
  let accessCount = 0;

  const commitCurrentBatch = async () => {
    if (opCount > 0) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
      accessCount = 0;
    }
  };

  const commitBatchIfNeeded = async (neededOps: number, neededAccessCalls: number) => {
    if (
      opCount > 0 &&
      (opCount + neededOps > MAX_BATCH_OPS ||
        accessCount + neededAccessCalls > MAX_BATCH_ACCESS_CALLS)
    ) {
      await commitCurrentBatch();
    }
  };

  try {
    const baseTime = Date.now();
    for (let index = 0; index < dedupedItems.length; index += 1) {
      const { item, branch } = dedupedItems[index];
      const cleanMobile = normalizeMobile(item.customerMobileNo);
      const custKey = `${branch.id}__${cleanMobile}`;
      const cleanName = (item.customerName.trim() || 'Customer').slice(0, 120);
      const pkgId = `pkg_${Math.round(item.packageValue)}_${Math.round(item.serviceValue)}`;
      const nowIso = new Date().toISOString();

      const cleanReceipt = item.receiptNo?.trim().slice(0, 40);
      const existingSold = cleanReceipt
        ? soldByReceiptMobile.get(`${branch.id}__${cleanReceipt.toLowerCase()}__${cleanMobile}`)
        : undefined;

      // Non-CRUD owners can import NEW records only (never overwrite/delete existing records)
      if (existingSold && !allowOverwrite) {
        skippedCount += 1;
        continue;
      }

      const used = sumServicesTotal(item.services);
      const balance = item.serviceValue - used;
      if (balance <= 0 || item.serviceValue <= 0) {
        closedCount += 1;
      } else {
        activeCount += 1;
      }
      importedCount += 1;

      const existingServicesDocs = existingSold
        ? await fetchSoldPackageServices(existingSold.id)
        : [];
      const needsCustomerWrite = !writtenCustomerKeys.has(custKey);
      const baseOpsNeeded =
        (needsCustomerWrite ? 1 : 0) +
        (!packageMap.has(pkgId) ? 1 : 0) +
        1 + // soldPackage
        existingServicesDocs.length;

      // soldPackages write triggers 2 existsAfter calls (customers + packages);
      // each created service doc triggers 1 existsAfter call (soldPackages).
      const canIncludeServicesInSameBatch =
        2 + item.services.length <= MAX_BATCH_ACCESS_CALLS &&
        baseOpsNeeded + item.services.length <= MAX_BATCH_OPS;

      const opsNeeded = canIncludeServicesInSameBatch
        ? baseOpsNeeded + item.services.length
        : baseOpsNeeded;
      const accessNeeded = canIncludeServicesInSameBatch
        ? 2 + item.services.length
        : 2;

      await commitBatchIfNeeded(opsNeeded, accessNeeded);

      const finalCustomerName =
        latestCustomerNameByKey.get(custKey) || cleanName;
      let customer = customerMap.get(custKey);
      if (!customer) {
        const customerId = makeBranchCustomerId(branch.id, cleanMobile);
        customer = {
          id: customerId,
          mobileNo: cleanMobile,
          name: finalCustomerName,
          branchId: branch.id,
          branchName: branch.name,
          createdAt: item.assignedAt || nowIso,
          createdBy: uid,
        };
        customerMap.set(custKey, customer);
        if (!writtenCustomerKeys.has(custKey)) {
          batch.set(doc(db, 'customers', customerId), customer);
          writtenCustomerKeys.add(custKey);
          opCount += 1;
        }
      } else if (
        allowOverwrite &&
        !writtenCustomerKeys.has(custKey) &&
        ((finalCustomerName && finalCustomerName !== customer.name) ||
          !customer.branchId)
      ) {
        customer = {
          ...customer,
          name: finalCustomerName,
          branchId: customer.branchId || branch.id,
          branchName: customer.branchName || branch.name,
        };
        customerMap.set(custKey, customer);
        batch.update(doc(db, 'customers', customer.id), {
          name: finalCustomerName,
          branchId: customer.branchId,
          branchName: customer.branchName,
        });
        writtenCustomerKeys.add(custKey);
        opCount += 1;
      }

      let pkg = packageMap.get(pkgId);
      if (!pkg) {
        pkg = {
          id: pkgId,
          code: `Pay ${Math.round(item.packageValue)} Get ${Math.round(item.serviceValue)}`,
          packageValue: item.packageValue,
          serviceValue: item.serviceValue,
          createdAt: item.assignedAt || nowIso,
          createdBy: uid,
        };
        packageMap.set(pkgId, pkg);
        batch.set(doc(db, 'packages', pkgId), pkg);
        opCount += 1;
      }

      const soldId = existingSold ? existingSold.id : `${makeId('sold_imp')}_${index}`;
      const branchKnownSold = allKnownSold.filter(
        (sp) => (sp.branchId || DEFAULT_BRANCH_ID) === branch.id
      );
      const receiptNo =
        cleanReceipt ||
        getNextReceiptNo(branchKnownSold, normalizeBranchCode(branch.code) || 'SLN');

      if (existingSold) {
        for (const oldSrv of existingServicesDocs) {
          batch.delete(doc(db, 'soldPackages', soldId, 'services', oldSrv.id));
          opCount += 1;
        }
        batch.update(doc(db, 'soldPackages', soldId), {
          branchId: branch.id,
          branchName: branch.name,
          customerId: customer.id,
          customerName: cleanName,
          packageId: pkg.id,
          packageValue: item.packageValue,
          serviceValue: item.serviceValue,
          servicesUsedTotal: used,
          servicesCount: item.services.length,
          assignedAt: item.assignedAt,
          updatedBy: uid,
          updatedByName: actorName,
          updatedAt: nowIso,
        });
        opCount += 1;
        accessCount += 2;
      } else {
        const createdSold = {
          id: soldId,
          receiptNo,
          branchId: branch.id,
          branchName: branch.name,
          customerId: customer.id,
          customerMobileNo: cleanMobile,
          customerName: cleanName,
          packageId: pkg.id,
          packageValue: item.packageValue,
          serviceValue: item.serviceValue,
          servicesUsedTotal: used,
          servicesCount: item.services.length,
          assignedAt: item.assignedAt,
          createdBy: uid,
          createdByName: actorName,
          updatedBy: uid,
          updatedByName: actorName,
          updatedAt: nowIso,
        };
        allKnownSold.push({ ...createdSold, services: [] });
        soldByReceiptMobile.set(
          `${branch.id}__${receiptNo.toLowerCase()}__${cleanMobile}`,
          { ...createdSold, services: [] }
        );
        batch.set(doc(db, 'soldPackages', soldId), createdSold);
        opCount += 1;
        accessCount += 2;
      }

      if (canIncludeServicesInSameBatch) {
        item.services.forEach((srv, sIdx) => {
          const srvId = `srv_imp_${baseTime}_${index}_${sIdx}`;
          batch.set(doc(db, 'soldPackages', soldId, 'services', srvId), {
            id: srvId,
            serviceName: (srv.serviceName || 'Service Visit').slice(0, 200),
            priceInclGst: srv.priceInclGst,
            date: (srv.date ?? '').slice(0, 20),
            createdAt: new Date(baseTime + sIdx).toISOString(),
            createdBy: uid,
            createdByName: actorName,
            updatedBy: uid,
            updatedByName: actorName,
            updatedAt: nowIso,
          });
          opCount += 1;
          accessCount += 1;
        });
      } else {
        // Commit soldPackage first so subsequent service chunks satisfy existsAfter(soldPackages/{soldId})
        await commitCurrentBatch();
        for (let sIdx = 0; sIdx < item.services.length; sIdx += 1) {
          await commitBatchIfNeeded(1, 1);
          const srv = item.services[sIdx];
          const srvId = `srv_imp_${baseTime}_${index}_${sIdx}`;
          batch.set(doc(db, 'soldPackages', soldId, 'services', srvId), {
            id: srvId,
            serviceName: (srv.serviceName || 'Service Visit').slice(0, 200),
            priceInclGst: srv.priceInclGst,
            date: (srv.date ?? '').slice(0, 20),
            createdAt: new Date(baseTime + sIdx).toISOString(),
            createdBy: uid,
            createdByName: actorName,
            updatedBy: uid,
            updatedByName: actorName,
            updatedAt: nowIso,
          });
          opCount += 1;
          accessCount += 1;
        }
      }
    }

    await commitCurrentBatch();

    return {
      importedCount,
      activeCount,
      closedCount,
      skippedCount,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'soldPackages');
  }
}

export async function resetDatabaseInFirestore(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  try {
    const [soldSnap, custSnap, pkgSnap] = await Promise.all([
      getDocs(query(collection(db, 'soldPackages'), limit(500))),
      getDocs(query(collection(db, 'customers'), limit(500))),
      getDocs(query(collection(db, 'packages'), limit(500))),
    ]);

    const deleteRefs = [];

    for (const spDoc of soldSnap.docs) {
      const srvSnap = await getDocs(
        query(collection(db, 'soldPackages', spDoc.id, 'services'), limit(500))
      );
      for (const sDoc of srvSnap.docs) {
        deleteRefs.push(sDoc.ref);
      }
      deleteRefs.push(spDoc.ref);
    }

    for (const cDoc of custSnap.docs) {
      deleteRefs.push(cDoc.ref);
    }

    for (const pDoc of pkgSnap.docs) {
      deleteRefs.push(pDoc.ref);
    }

    for (let i = 0; i < deleteRefs.length; i += MAX_BATCH_OPS) {
      const chunk = deleteRefs.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'soldPackages');
  }
}

export interface OwnerPackageServiceDraft {
  id?: string;
  serviceName: string;
  priceInclGst: number;
  date: string;
}

export interface OwnerUpdateSoldPackageInput {
  receiptNo: string;
  customerName: string;
  customerMobileNo: string;
  packageValue: number;
  serviceValue: number;
  assignedDate: string;
  branchId?: string;
  branchName?: string;
  services: OwnerPackageServiceDraft[];
}

export async function updateSoldPackageByOwnerInFirestore(
  soldPackageId: string,
  input: OwnerUpdateSoldPackageInput,
  actorNameInput?: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const actorName = resolveActorName(actorNameInput);
  const soldPath = `soldPackages/${soldPackageId}`;
  const soldRef = doc(db, 'soldPackages', soldPackageId);
  const cleanMobile = normalizeMobile(input.customerMobileNo);
  if (cleanMobile.length !== 10) {
    throw new Error('Enter a valid 10-digit mobile number.');
  }
  const cleanName = (input.customerName.trim() || 'Customer').slice(0, 120);
  const pkgId = `pkg_${Math.round(input.packageValue)}_${Math.round(input.serviceValue)}`;
  const pkgRef = doc(db, 'packages', pkgId);

  let existingData: SoldPackage;
  let pkgSnapExists = false;
  let existingServices: SoldServiceItem[] = [];

  try {
    const [soldSnap, pkgSnap, srvList] = await Promise.all([
      getDoc(soldRef),
      getDoc(pkgRef),
      fetchSoldPackageServices(soldPackageId),
    ]);
    if (!soldSnap.exists()) {
      throw new Error('Package record no longer exists.');
    }
    existingData = soldSnap.data() as SoldPackage;
    pkgSnapExists = pkgSnap.exists();
    existingServices = srvList;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, soldPath);
  }

  const targetBranchId = (
    input.branchId?.trim() ||
    existingData.branchId?.trim() ||
    DEFAULT_BRANCH_ID
  ).slice(0, 120);
  const targetBranchName = (
    input.branchName?.trim() ||
    existingData.branchName?.trim() ||
    DEFAULT_BRANCH_NAME
  ).slice(0, 120);
  const customerId = makeBranchCustomerId(targetBranchId, cleanMobile);
  const custRef = doc(db, 'customers', customerId);

  let custSnapExists = false;
  let existingCustName = '';
  try {
    const custSnap = await getDoc(custRef);
    custSnapExists = custSnap.exists();
    if (custSnapExists) {
      existingCustName = String(custSnap.data()?.name ?? '');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `customers/${customerId}`);
  }

  const nowIso = new Date().toISOString();
  const baseTime = Date.now();
  const cleanReceipt = (input.receiptNo.trim() || existingData.receiptNo).slice(0, 40);
  const existingYmd = parseDateToYmd(existingData.assignedAt) || '';
  const assignedAt =
    input.assignedDate && input.assignedDate !== existingYmd
      ? buildTimestampForDate(input.assignedDate)
      : existingData.assignedAt || nowIso;

  const normalizedServices = input.services.map((srv) => ({
    id: srv.id,
    serviceName: (srv.serviceName.trim() || 'Service Visit').slice(0, 200),
    priceInclGst:
      Number.isFinite(srv.priceInclGst) && srv.priceInclGst >= 0
        ? srv.priceInclGst
        : 0,
    date: (srv.date || input.assignedDate || '').slice(0, 20),
  }));

  const servicesUsedTotal = normalizedServices.reduce(
    (sum, s) => sum + s.priceInclGst,
    0
  );
  const servicesCount = normalizedServices.length;

  const existingById = new Map<string, SoldServiceItem>();
  for (const s of existingServices) {
    existingById.set(s.id, s);
  }
  const keptIds = new Set<string>();

  const batch = writeBatch(db);

  if (!custSnapExists) {
    batch.set(custRef, {
      id: customerId,
      mobileNo: cleanMobile,
      name: cleanName,
      branchId: targetBranchId,
      branchName: targetBranchName,
      createdAt: nowIso,
      createdBy: uid,
    });
  } else if (cleanName && cleanName !== existingCustName) {
    batch.update(custRef, { name: cleanName });
  }

  if (!pkgSnapExists) {
    batch.set(pkgRef, {
      id: pkgId,
      code: `Pay ${Math.round(input.packageValue)} Get ${Math.round(input.serviceValue)}`,
      packageValue: input.packageValue,
      serviceValue: input.serviceValue,
      createdAt: nowIso,
      createdBy: uid,
    });
  }

  normalizedServices.forEach((srv, idx) => {
    if (srv.id && existingById.has(srv.id)) {
      keptIds.add(srv.id);
      const prev = existingById.get(srv.id)!;
      if (
        prev.serviceName !== srv.serviceName ||
        prev.priceInclGst !== srv.priceInclGst ||
        prev.date !== srv.date
      ) {
        batch.update(doc(db, 'soldPackages', soldPackageId, 'services', srv.id), {
          serviceName: srv.serviceName,
          priceInclGst: srv.priceInclGst,
          date: srv.date,
          updatedBy: uid,
          updatedByName: actorName,
          updatedAt: nowIso,
        });
      }
    } else {
      const srvId = `${makeId('srv')}_${idx}`;
      batch.set(doc(db, 'soldPackages', soldPackageId, 'services', srvId), {
        id: srvId,
        serviceName: srv.serviceName,
        priceInclGst: srv.priceInclGst,
        date: srv.date,
        createdAt: new Date(baseTime + idx).toISOString(),
        createdBy: uid,
        createdByName: actorName,
        updatedBy: uid,
        updatedByName: actorName,
        updatedAt: nowIso,
      });
    }
  });

  for (const prev of existingServices) {
    if (!keptIds.has(prev.id)) {
      batch.delete(doc(db, 'soldPackages', soldPackageId, 'services', prev.id));
    }
  }

  batch.update(soldRef, {
    receiptNo: cleanReceipt,
    branchId: targetBranchId,
    branchName: targetBranchName,
    customerId,
    customerMobileNo: cleanMobile,
    customerName: cleanName,
    packageId: pkgId,
    packageValue: input.packageValue,
    serviceValue: input.serviceValue,
    servicesUsedTotal,
    servicesCount,
    assignedAt,
    updatedBy: uid,
    updatedByName: actorName,
    updatedAt: nowIso,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, soldPath);
  }
}

export async function assignLegacyRecordsToBranchInFirestore(
  targetBranch: BranchRef,
  soldPackages: SoldPackage[],
  customers: Customer[],
  managers: ManagerAccount[],
  actorNameInput?: string
): Promise<{ updatedPackages: number; updatedCustomers: number; updatedManagers: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  const actorName = resolveActorName(actorNameInput);
  const nowIso = new Date().toISOString();

  const legacyCustomers = customers.filter((c) => !c.branchId);
  const legacyPackages = soldPackages.filter((sp) => !sp.branchId);
  const legacyManagers = managers.filter((m) => !m.branchId);

  let batch: WriteBatch = writeBatch(db);
  let opCount = 0;
  let accessCount = 0;

  const commit = async () => {
    if (opCount > 0) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
      accessCount = 0;
    }
  };

  try {
    // Tag legacy managers
    for (const mgr of legacyManagers) {
      if (opCount + 1 > MAX_BATCH_OPS) await commit();
      batch.update(doc(db, 'managers', mgr.id), {
        branchId: targetBranch.id,
        branchName: targetBranch.name.slice(0, 120),
      });
      opCount += 1;
    }

    // Tag legacy customers
    for (const cust of legacyCustomers) {
      if (opCount + 1 > MAX_BATCH_OPS) await commit();
      batch.update(doc(db, 'customers', cust.id), {
        branchId: targetBranch.id,
        branchName: targetBranch.name.slice(0, 120),
      });
      opCount += 1;
    }

    // Flush before soldPackages updates so existsAfter sees updated docs cleanly
    await commit();

    // Each soldPackage owner update triggers 2 existsAfter calls; stay <= 14
    for (const sp of legacyPackages) {
      if (opCount + 1 > MAX_BATCH_OPS || accessCount + 2 > MAX_BATCH_ACCESS_CALLS) {
        await commit();
      }
      batch.update(doc(db, 'soldPackages', sp.id), {
        branchId: targetBranch.id,
        branchName: targetBranch.name.slice(0, 120),
        updatedBy: uid,
        updatedByName: actorName,
        updatedAt: nowIso,
      });
      opCount += 1;
      accessCount += 2;
    }

    await commit();

    return {
      updatedPackages: legacyPackages.length,
      updatedCustomers: legacyCustomers.length,
      updatedManagers: legacyManagers.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'soldPackages');
  }
}

export async function applyInvoiceRenumberPlanInFirestore(
  items: InvoiceRenumberPlanItem[],
  actorNameInput?: string
): Promise<{ updatedPackages: number; updatedRegular: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  if (items.length === 0) {
    return { updatedPackages: 0, updatedRegular: 0 };
  }

  const actorName = resolveActorName(actorNameInput);
  const nowIso = new Date().toISOString();

  let batch: WriteBatch = writeBatch(db);
  let opCount = 0;
  let accessCount = 0;
  let updatedPackages = 0;
  let updatedRegular = 0;

  const commit = async () => {
    if (opCount > 0) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
      accessCount = 0;
    }
  };

  try {
    for (const item of items) {
      // soldPackages updates consume 2 existsAfter calls; regularInvoices consume 1
      const ruleAccessCost = item.kind === 'package' ? 2 : 1;
      if (opCount + 1 > MAX_BATCH_OPS || accessCount + ruleAccessCost > MAX_BATCH_ACCESS_CALLS) {
        await commit();
      }
      const colName = item.kind === 'package' ? 'soldPackages' : 'regularInvoices';
      batch.update(doc(db, colName, item.id), {
        receiptNo: item.newReceiptNo.slice(0, 40),
        updatedBy: uid,
        updatedByName: actorName,
        updatedAt: nowIso,
      });
      opCount += 1;
      accessCount += ruleAccessCost;
      if (item.kind === 'package') updatedPackages += 1;
      else updatedRegular += 1;
    }

    await commit();
    return { updatedPackages, updatedRegular };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'soldPackages');
  }
}

export async function deleteSoldPackageInFirestore(
  soldPackageId: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const soldPath = `soldPackages/${soldPackageId}`;
  try {
    const srvSnap = await getDocs(
      query(collection(db, 'soldPackages', soldPackageId, 'services'), limit(500))
    );
    const deleteRefs = srvSnap.docs.map((d) => d.ref);
    deleteRefs.push(doc(db, 'soldPackages', soldPackageId));

    for (let i = 0; i < deleteRefs.length; i += MAX_BATCH_OPS) {
      const chunk = deleteRefs.slice(i, i + MAX_BATCH_OPS);
      const batch = writeBatch(db);
      for (const ref of chunk) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, soldPath);
  }
}

export interface OwnerUpdateRegularInvoiceInput {
  receiptNo: string;
  customerName: string;
  customerMobileNo: string;
  serviceValue: number;
  date: string;
  branchId?: string;
  branchName?: string;
}

export function subscribeRegularInvoices(
  onData: (items: RegularInvoice[]) => void,
  onError?: (err: Error) => void,
  branchId?: string
): () => void {
  const path = 'regularInvoices';
  const q = branchId
    ? query(
        collection(db, path),
        where('branchId', '==', branchId),
        limit(SUBSCRIPTION_LIMIT)
      )
    : query(
        collection(db, path),
        orderBy('createdAt', 'desc'),
        limit(SUBSCRIPTION_LIMIT)
      );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: RegularInvoice[] = snapshot.docs.map((d) => {
        const data = d.data() as RegularInvoice;
        return {
          ...data,
          id: d.id,
          serviceValue: Number(data.serviceValue ?? 0),
        };
      });
      rows.sort(compareRegularInvoicesNewestFirst);
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError && err instanceof Error) {
          onError(err);
        } else {
          throw err;
        }
      }
    }
  );
}

export async function createRegularInvoiceInFirestore(
  existingSoldPackages: SoldPackage[],
  existingRegularInvoices: RegularInvoice[],
  payload: {
    customerMobileNo: string;
    customerName: string;
    serviceValue: number;
    date: string;
    actorName?: string;
    branch?: BranchRef;
  }
): Promise<RegularInvoice> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const liveBranch = await resolveLiveBranchForBilling(
    payload.branch?.id || DEFAULT_BRANCH_ID,
    payload.branch
  );
  const { branchId, branchName, branchCode } = liveBranch;

  const actorName = resolveActorName(payload.actorName);
  const normalizedMobile = normalizeMobile(payload.customerMobileNo);
  if (normalizedMobile.length !== 10) {
    throw new Error('Enter a valid 10-digit mobile number.');
  }
  const cleanName = payload.customerName.trim().slice(0, 120);
  if (!cleanName) {
    throw new Error('Enter the customer name.');
  }
  if (!Number.isFinite(payload.serviceValue) || payload.serviceValue <= 0) {
    throw new Error('Service value must be greater than ₹0.');
  }

  const customerId = makeBranchCustomerId(branchId, normalizedMobile);
  const invoiceId = makeId('reg');
  const branchSold = existingSoldPackages.filter(
    (sp) => (sp.branchId || DEFAULT_BRANCH_ID) === branchId
  );
  const branchRegular = existingRegularInvoices.filter(
    (ri) => (ri.branchId || DEFAULT_BRANCH_ID) === branchId
  );
  const receiptNo = getNextReceiptNo([...branchSold, ...branchRegular], branchCode);
  const nowIso = new Date().toISOString();
  const cleanDate = (payload.date || '').trim().slice(0, 20);

  const custRef = doc(db, 'customers', customerId);
  const invRef = doc(db, 'regularInvoices', invoiceId);

  let custSnapExists = false;
  let existingCustName = '';
  try {
    const custSnap = await getDoc(custRef);
    custSnapExists = custSnap.exists();
    if (custSnapExists) {
      existingCustName = String(custSnap.data()?.name ?? '');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `customers/${customerId}`);
  }

  const batch = writeBatch(db);
  if (!custSnapExists) {
    batch.set(custRef, {
      id: customerId,
      mobileNo: normalizedMobile,
      name: cleanName,
      branchId,
      branchName,
      createdAt: nowIso,
      createdBy: uid,
    });
  } else if (cleanName && cleanName !== existingCustName) {
    batch.update(custRef, { name: cleanName });
  }

  const docData: RegularInvoice = {
    id: invoiceId,
    receiptNo,
    branchId,
    branchName,
    customerId,
    customerMobileNo: normalizedMobile,
    customerName: cleanName || existingCustName || 'Customer',
    serviceValue: payload.serviceValue,
    date: cleanDate,
    createdAt: nowIso,
    createdBy: uid,
    createdByName: actorName,
    updatedBy: uid,
    updatedByName: actorName,
    updatedAt: nowIso,
  };

  batch.set(invRef, docData);

  try {
    await batch.commit();
    return docData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `regularInvoices/${invoiceId}`);
  }
}

export async function updateRegularInvoiceInFirestore(
  invoiceId: string,
  input: OwnerUpdateRegularInvoiceInput,
  actorNameInput?: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const actorName = resolveActorName(actorNameInput);
  const invPath = `regularInvoices/${invoiceId}`;
  const invRef = doc(db, 'regularInvoices', invoiceId);
  const cleanMobile = normalizeMobile(input.customerMobileNo);
  if (cleanMobile.length !== 10) {
    throw new Error('Enter a valid 10-digit mobile number.');
  }
  const cleanName = (input.customerName.trim() || 'Customer').slice(0, 120);
  if (!Number.isFinite(input.serviceValue) || input.serviceValue <= 0) {
    throw new Error('Service value must be greater than ₹0.');
  }

  let existingData: RegularInvoice;
  try {
    const invSnap = await getDoc(invRef);
    if (!invSnap.exists()) {
      throw new Error('Regular invoice record no longer exists.');
    }
    existingData = invSnap.data() as RegularInvoice;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, invPath);
  }

  const targetBranchId = (
    input.branchId?.trim() ||
    existingData.branchId?.trim() ||
    DEFAULT_BRANCH_ID
  ).slice(0, 120);
  const targetBranchName = (
    input.branchName?.trim() ||
    existingData.branchName?.trim() ||
    DEFAULT_BRANCH_NAME
  ).slice(0, 120);
  const customerId = makeBranchCustomerId(targetBranchId, cleanMobile);
  const custRef = doc(db, 'customers', customerId);

  let custSnapExists = false;
  let existingCustName = '';
  try {
    const custSnap = await getDoc(custRef);
    custSnapExists = custSnap.exists();
    if (custSnapExists) {
      existingCustName = String(custSnap.data()?.name ?? '');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `customers/${customerId}`);
  }

  const nowIso = new Date().toISOString();
  const cleanReceipt = (input.receiptNo.trim() || existingData.receiptNo).slice(0, 40);
  const batch = writeBatch(db);

  if (!custSnapExists) {
    batch.set(custRef, {
      id: customerId,
      mobileNo: cleanMobile,
      name: cleanName,
      branchId: targetBranchId,
      branchName: targetBranchName,
      createdAt: nowIso,
      createdBy: uid,
    });
  } else if (cleanName && cleanName !== existingCustName) {
    batch.update(custRef, { name: cleanName });
  }

  batch.update(invRef, {
    receiptNo: cleanReceipt,
    branchId: targetBranchId,
    branchName: targetBranchName,
    customerId,
    customerMobileNo: cleanMobile,
    customerName: cleanName,
    serviceValue: input.serviceValue,
    date: (input.date || existingData.date).slice(0, 20),
    updatedBy: uid,
    updatedByName: actorName,
    updatedAt: nowIso,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, invPath);
  }
}

export async function deleteRegularInvoiceInFirestore(
  invoiceId: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  const invPath = `regularInvoices/${invoiceId}`;
  try {
    await deleteDoc(doc(db, 'regularInvoices', invoiceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, invPath);
  }
}

