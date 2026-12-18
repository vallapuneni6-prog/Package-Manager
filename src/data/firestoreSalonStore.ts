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
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  auth,
  db,
  emailToManagerId,
  handleFirestoreError,
  hashPasscode,
  OperationType,
  OWNER_EMAIL,
  provisionEmailPasswordAccount,
} from '../firebase';
import {
  Customer,
  ManagerAccount,
  OwnerAccount,
  PackageTemplate,
  SoldPackage,
  SoldServiceItem,
} from '../types/salon';
import {
  formatDateShort,
  getNextReceiptNo,
  ImportedPackageInput,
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

export interface StaffAccessResolution {
  isAuthorized: boolean;
  isOwner: boolean;
  isManager: boolean;
  ownerAccount: OwnerAccount | null;
  managerAccount: ManagerAccount | null;
}

export async function resolveStaffAccess(user: User): Promise<StaffAccessResolution> {
  const cleanEmail = (user.email ?? '').trim().toLowerCase();
  if (!cleanEmail) {
    return {
      isAuthorized: false,
      isOwner: false,
      isManager: false,
      ownerAccount: null,
      managerAccount: null,
    };
  }

  const isPasswordProvider = user.providerData.some(
    (p) => p.providerId === 'password'
  );
  const accountKey = emailToManagerId(cleanEmail);

  // 1. Check registered Owner accounts (/owners/{emailKey})
  const ownerPath = `owners/${accountKey}`;
  try {
    const ownerSnap = await getDoc(doc(db, 'owners', accountKey));
    if (ownerSnap.exists()) {
      const data = ownerSnap.data() as OwnerAccount;
      if (user.emailVerified || (isPasswordProvider && data.authUid === user.uid)) {
        return {
          isAuthorized: true,
          isOwner: true,
          isManager: true,
          ownerAccount: data,
          managerAccount: null,
        };
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, ownerPath);
  }

  // 2. Bootstrapped primary owner email
  if (user.emailVerified && cleanEmail === OWNER_EMAIL) {
    return {
      isAuthorized: true,
      isOwner: true,
      isManager: true,
      ownerAccount: null,
      managerAccount: null,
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
          isManager: true,
          ownerAccount: null,
          managerAccount: null,
        };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, adminPath);
    }
  }

  // 4. Registered Manager accounts (/managers/{emailKey})
  const managerPath = `managers/${accountKey}`;
  try {
    const mgrSnap = await getDoc(doc(db, 'managers', accountKey));
    if (mgrSnap.exists()) {
      const data = mgrSnap.data() as ManagerAccount;
      if (user.emailVerified || (isPasswordProvider && data.authUid === user.uid)) {
        return {
          isAuthorized: true,
          isOwner: false,
          isManager: true,
          ownerAccount: null,
          managerAccount: data,
        };
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, managerPath);
  }

  return {
    isAuthorized: false,
    isOwner: false,
    isManager: false,
    ownerAccount: null,
    managerAccount: null,
  };
}

export function subscribeSoldPackages(
  onData: (items: SoldPackage[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'soldPackages';
  const q = query(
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
  onError?: (err: Error) => void
): () => void {
  const path = 'customers';
  const q = query(collection(db, path), limit(SUBSCRIPTION_LIMIT));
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
      const rows = snapshot.docs.map((d) => ({
        ...(d.data() as ManagerAccount),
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
      const rows = snapshot.docs.map((d) => ({
        ...(d.data() as OwnerAccount),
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

export async function fetchSoldPackageServices(
  soldPackageId: string
): Promise<SoldServiceItem[]> {
  const path = `soldPackages/${soldPackageId}/services`;
  try {
    const q = query(
      collection(db, 'soldPackages', soldPackageId, 'services'),
      orderBy('createdAt', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as SoldServiceItem),
      id: d.id,
    }));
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

export async function createManagerInFirestore(payload: {
  name: string;
  mobileNo: string;
  email: string;
  password: string;
}): Promise<ManagerAccount> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const cleanEmail = payload.email.trim().toLowerCase();
  const managerId = emailToManagerId(cleanEmail);
  const path = `managers/${managerId}`;
  const authUid = await provisionEmailPasswordAccount(cleanEmail, payload.password, 'manager');
  const passcodeHash = await hashPasscode(payload.password);

  const docData: ManagerAccount & {
    authUid: string;
    passcodeHash: string;
    createdBy: string;
  } = {
    id: managerId,
    name: payload.name.trim(),
    mobileNo: normalizeMobile(payload.mobileNo),
    email: cleanEmail,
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

export async function createOwnerInFirestore(payload: {
  name: string;
  mobileNo: string;
  email: string;
  password: string;
}): Promise<OwnerAccount> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const cleanEmail = payload.email.trim().toLowerCase();
  const ownerId = emailToManagerId(cleanEmail);
  const path = `owners/${ownerId}`;
  const authUid = await provisionEmailPasswordAccount(cleanEmail, payload.password, 'owner');
  const passcodeHash = await hashPasscode(payload.password);

  const docData: OwnerAccount & {
    authUid: string;
    passcodeHash: string;
    createdBy: string;
  } = {
    id: ownerId,
    name: payload.name.trim(),
    mobileNo: normalizeMobile(payload.mobileNo),
    email: cleanEmail,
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
  }
): Promise<{ receiptNo: string; soldId: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }

  const actorName = resolveActorName(payload.actorName);
  const normalizedMobile = normalizeMobile(payload.customerMobileNo);
  const customerId = normalizedMobile;
  const cleanName = payload.customerName.trim();
  const pkgId = `pkg_${Math.round(payload.payAmount)}_${Math.round(payload.getAmount)}`;
  const soldId = makeId('sold');
  const receiptNo = getNextReceiptNo(existingSoldPackages);
  const nowIso = new Date().toISOString();
  const assignedAt = payload.date
    ? new Date(`${payload.date}T12:00:00`).toISOString()
    : nowIso;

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
  actorNameInput?: string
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
      const currentUsed = Number(data.servicesUsedTotal ?? 0);
      const currentCount = Number(data.servicesCount ?? 0);

      const previousBalance = serviceValue - currentUsed;
      const nextUsed = currentUsed + newServicesAmount;
      const nextBalance = serviceValue - nextUsed;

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
      });

      return { previousBalance, nextUsed, nextBalance };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `soldPackages/${soldPackageId}`);
  }
}

export async function importSoldPackagesInFirestore(
  existingCustomers: Customer[],
  existingPackages: PackageTemplate[],
  existingSoldPackages: SoldPackage[],
  items: ImportedPackageInput[],
  actorNameInput?: string
): Promise<{ importedCount: number; activeCount: number; closedCount: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required.');
  }
  const actorName = resolveActorName(actorNameInput);

  const customerMap = new Map<string, Customer>();
  for (const c of existingCustomers) {
    customerMap.set(c.mobileNo, c);
  }

  const packageMap = new Map<string, PackageTemplate>();
  for (const p of existingPackages) {
    packageMap.set(p.id, p);
  }

  const soldByReceiptMobile = new Map<string, SoldPackage>();
  const allKnownSold = [...existingSoldPackages];
  for (const sp of existingSoldPackages) {
    soldByReceiptMobile.set(
      `${sp.receiptNo.trim().toLowerCase()}__${sp.customerMobileNo}`,
      sp
    );
  }

  // Ensure Firestore existence check for customers & packages not in local state
  const missingMobiles = Array.from(
    new Set(
      items
        .map((i) => normalizeMobile(i.customerMobileNo))
        .filter((m) => m.length === 10 && !customerMap.has(m))
    )
  );
  const missingPkgIds = Array.from(
    new Set(
      items
        .map((i) => `pkg_${Math.round(i.packageValue)}_${Math.round(i.serviceValue)}`)
        .filter((id) => !packageMap.has(id))
    )
  );

  try {
    await Promise.all([
      ...missingMobiles.map(async (m) => {
        const snap = await getDoc(doc(db, 'customers', m));
        if (snap.exists()) {
          customerMap.set(m, snap.data() as Customer);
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

  // Deduplicate rows with identical receiptNo + mobileNo within the same file (latest row wins)
  const dedupedItems: ImportedPackageInput[] = [];
  const seenReceiptIndex = new Map<string, number>();
  for (const item of items) {
    const cleanMobile = normalizeMobile(item.customerMobileNo);
    const cleanReceipt = item.receiptNo?.trim().slice(0, 40);
    if (cleanReceipt) {
      const key = `${cleanReceipt.toLowerCase()}__${cleanMobile}`;
      const prevIdx = seenReceiptIndex.get(key);
      if (prevIdx !== undefined) {
        dedupedItems[prevIdx] = item;
        continue;
      }
      seenReceiptIndex.set(key, dedupedItems.length);
    }
    dedupedItems.push(item);
  }

  const latestCustomerNameByMobile = new Map<string, string>();
  for (const item of dedupedItems) {
    const m = normalizeMobile(item.customerMobileNo);
    const n = item.customerName.trim().slice(0, 120);
    if (m.length === 10 && n) {
      latestCustomerNameByMobile.set(m, n);
    }
  }
  const writtenCustomerMobiles = new Set<string>();

  let activeCount = 0;
  let closedCount = 0;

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
      const item = dedupedItems[index];
      const cleanMobile = normalizeMobile(item.customerMobileNo);
      const cleanName = (item.customerName.trim() || 'Customer').slice(0, 120);
      const pkgId = `pkg_${Math.round(item.packageValue)}_${Math.round(item.serviceValue)}`;
      const nowIso = new Date().toISOString();

      const used = sumServicesTotal(item.services);
      const balance = item.serviceValue - used;
      if (balance <= 0 || item.serviceValue <= 0) {
        closedCount += 1;
      } else {
        activeCount += 1;
      }

      const cleanReceipt = item.receiptNo?.trim().slice(0, 40);
      const existingSold = cleanReceipt
        ? soldByReceiptMobile.get(`${cleanReceipt.toLowerCase()}__${cleanMobile}`)
        : undefined;

      const existingServicesDocs = existingSold
        ? await fetchSoldPackageServices(existingSold.id)
        : [];
      const needsCustomerWrite = !writtenCustomerMobiles.has(cleanMobile);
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
        latestCustomerNameByMobile.get(cleanMobile) || cleanName;
      let customer = customerMap.get(cleanMobile);
      if (!customer) {
        customer = {
          id: cleanMobile,
          mobileNo: cleanMobile,
          name: finalCustomerName,
          createdAt: item.assignedAt || nowIso,
          createdBy: uid,
        };
        customerMap.set(cleanMobile, customer);
        if (!writtenCustomerMobiles.has(cleanMobile)) {
          batch.set(doc(db, 'customers', cleanMobile), customer);
          writtenCustomerMobiles.add(cleanMobile);
          opCount += 1;
        }
      } else if (
        !writtenCustomerMobiles.has(cleanMobile) &&
        finalCustomerName &&
        finalCustomerName !== customer.name
      ) {
        customer = { ...customer, name: finalCustomerName };
        customerMap.set(cleanMobile, customer);
        batch.update(doc(db, 'customers', cleanMobile), { name: finalCustomerName });
        writtenCustomerMobiles.add(cleanMobile);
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
      const receiptNo = cleanReceipt || getNextReceiptNo(allKnownSold);

      if (existingSold) {
        for (const oldSrv of existingServicesDocs) {
          batch.delete(doc(db, 'soldPackages', soldId, 'services', oldSrv.id));
          opCount += 1;
        }
        batch.update(doc(db, 'soldPackages', soldId), {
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
          `${receiptNo.toLowerCase()}__${cleanMobile}`,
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
      importedCount: dedupedItems.length,
      activeCount,
      closedCount,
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
  const custRef = doc(db, 'customers', cleanMobile);
  const pkgRef = doc(db, 'packages', pkgId);

  let existingData: SoldPackage;
  let custSnapExists = false;
  let existingCustName = '';
  let pkgSnapExists = false;
  let existingServices: SoldServiceItem[] = [];

  try {
    const [soldSnap, custSnap, pkgSnap, srvList] = await Promise.all([
      getDoc(soldRef),
      getDoc(custRef),
      getDoc(pkgRef),
      fetchSoldPackageServices(soldPackageId),
    ]);
    if (!soldSnap.exists()) {
      throw new Error('Package record no longer exists.');
    }
    existingData = soldSnap.data() as SoldPackage;
    custSnapExists = custSnap.exists();
    if (custSnapExists) {
      existingCustName = String(custSnap.data()?.name ?? '');
    }
    pkgSnapExists = pkgSnap.exists();
    existingServices = srvList;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, soldPath);
  }

  const nowIso = new Date().toISOString();
  const baseTime = Date.now();
  const cleanReceipt = (input.receiptNo.trim() || existingData.receiptNo).slice(0, 40);
  const existingYmd = parseDateToYmd(existingData.assignedAt) || '';
  const assignedAt =
    input.assignedDate && input.assignedDate !== existingYmd
      ? new Date(`${input.assignedDate}T12:00:00`).toISOString()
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
      id: cleanMobile,
      mobileNo: cleanMobile,
      name: cleanName,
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
    customerId: cleanMobile,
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
