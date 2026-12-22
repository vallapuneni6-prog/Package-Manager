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
import {
  BranchRef,
  OwnerUpdateRegularInvoiceInput,
  OwnerUpdateSoldPackageInput,
  StaffAccessResolution,
} from './firestoreSalonStore';
import {
  CRUD_OWNER_USERNAME,
  emailToUsername,
  isValidUsername,
  normalizeUsername,
  OWNER_EMAIL,
  SUPER_OWNER_EMAIL,
  SUPER_OWNER_USERNAME,
  usernameToAuthEmail,
} from '../firebase';

const LEGACY_STORAGE_KEY = 'naturals_local_demo_state_v1';
const STORAGE_KEY = 'naturals_local_demo_state_v2';
const SESSION_KEY = 'naturals_local_demo_session_v1';

export interface LocalDemoUser {
  uid: string;
  username: string;
  email: string;
  displayName: string;
}

interface LocalDemoState {
  branches: SalonBranch[];
  packages: PackageTemplate[];
  customers: Customer[];
  managers: ManagerAccount[];
  owners: OwnerAccount[];
  soldPackages: SoldPackage[];
  regularInvoices: RegularInvoice[];
  managerPasswords: Record<string, string>;
  ownerPasswords: Record<string, string>;
}

type Listener = () => void;
const listeners = new Set<Listener>();
const authListeners = new Set<(user: LocalDemoUser | null) => void>();

function notifyData() {
  listeners.forEach((fn) => fn());
}

function notifyAuth() {
  const user = getLocalDemoUser();
  authListeners.forEach((fn) => fn(user));
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now()}_${rand}`;
}

function emailKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
}

function buildSeedState(): LocalDemoState {
  const nowIso = new Date().toISOString();

  const owners: OwnerAccount[] = [
    {
      id: emailKey(SUPER_OWNER_EMAIL),
      name: 'Venkat Vallapuneni',
      mobileNo: '9849000001',
      username: SUPER_OWNER_USERNAME,
      email: SUPER_OWNER_EMAIL,
      authUid: 'own_super',
      createdAt: nowIso,
      createdBy: 'own_super',
    },
    {
      id: emailKey(OWNER_EMAIL),
      name: 'Primary Owner',
      mobileNo: '9849000002',
      username: CRUD_OWNER_USERNAME,
      email: OWNER_EMAIL,
      authUid: 'own_partner',
      createdAt: nowIso,
      createdBy: 'own_super',
    },
  ];

  return {
    branches: [],
    packages: [],
    customers: [],
    managers: [],
    owners,
    soldPackages: [],
    regularInvoices: [],
    managerPasswords: {},
    ownerPasswords: {
      [SUPER_OWNER_USERNAME]: 'demo123',
      [CRUD_OWNER_USERNAME]: 'demo123',
      [SUPER_OWNER_EMAIL]: 'demo123',
      [OWNER_EMAIL]: 'demo123',
    },
  };
}

let memoryState: LocalDemoState | null = null;

function hydrateAccountUsernames(raw: LocalDemoState): LocalDemoState {
  const nextOwnerPasswords = { ...(raw.ownerPasswords || {}) };
  const nextManagerPasswords = { ...(raw.managerPasswords || {}) };

  const owners = (raw.owners || []).map((o) => {
    const username = o.username ? normalizeUsername(o.username) : emailToUsername(o.email || o.id);
    if (!nextOwnerPasswords[username] && o.email && nextOwnerPasswords[o.email.toLowerCase()]) {
      nextOwnerPasswords[username] = nextOwnerPasswords[o.email.toLowerCase()];
    }
    return { ...o, username };
  });

  const managers = (raw.managers || []).map((m) => {
    const username = m.username ? normalizeUsername(m.username) : emailToUsername(m.email || m.id);
    if (!nextManagerPasswords[username] && m.email && nextManagerPasswords[m.email.toLowerCase()]) {
      nextManagerPasswords[username] = nextManagerPasswords[m.email.toLowerCase()];
    }
    return { ...m, username };
  });

  return {
    ...raw,
    regularInvoices: Array.isArray(raw.regularInvoices) ? raw.regularInvoices : [],
    owners,
    managers,
    ownerPasswords: nextOwnerPasswords,
    managerPasswords: nextManagerPasswords,
  };
}

function readState(): LocalDemoState {
  if (memoryState) return memoryState;
  try {
    // Drop old pre-seeded dummy storage key so users start from a clean slate
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalDemoState;
      if (parsed && Array.isArray(parsed.branches) && Array.isArray(parsed.soldPackages)) {
        const hydrated = hydrateAccountUsernames(parsed);
        memoryState = hydrated;
        return hydrated;
      }
    }
  } catch {
    // Fall back to fresh empty state
  }
  const seeded = buildSeedState();
  memoryState = seeded;
  persistState(seeded);
  return seeded;
}

function persistState(next: LocalDemoState) {
  memoryState = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors in demo mode
  }
}

export function resetLocalDemoData(): void {
  const seeded = buildSeedState();
  persistState(seeded);
  notifyData();
}

export function getLocalDemoUser(): LocalDemoUser | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalDemoUser> & { email?: string };
    if (!parsed || !parsed.uid) return null;
    const email = parsed.email || '';
    return {
      uid: parsed.uid,
      username: parsed.username ? normalizeUsername(parsed.username) : emailToUsername(email),
      email,
      displayName: parsed.displayName || parsed.username || 'Staff',
    };
  } catch {
    return null;
  }
}

export function subscribeLocalAuth(
  cb: (user: LocalDemoUser | null) => void
): () => void {
  authListeners.add(cb);
  cb(getLocalDemoUser());
  return () => {
    authListeners.delete(cb);
  };
}

export async function signInLocalDemo(
  usernameOrEmail: string,
  password: string
): Promise<LocalDemoUser> {
  const state = readState();
  const clean = usernameOrEmail.trim().toLowerCase();
  const cleanUser = clean.includes('@') ? emailToUsername(clean) : normalizeUsername(clean);

  const owner = state.owners.find(
    (o) =>
      normalizeUsername(o.username) === cleanUser ||
      (clean.includes('@') && o.email.toLowerCase() === clean)
  );
  if (owner) {
    const expected =
      state.ownerPasswords[normalizeUsername(owner.username)] ??
      state.ownerPasswords[owner.email.toLowerCase()];
    if (expected && password && password !== expected) {
      throw new Error('Invalid Owner Username or Password. (Hint: demo123 or use a Quick Demo button below.)');
    }
    const user: LocalDemoUser = {
      uid: owner.authUid || owner.id,
      username: owner.username,
      email: owner.email,
      displayName: owner.name,
    };
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    notifyAuth();
    return user;
  }

  const mgr = state.managers.find(
    (m) =>
      normalizeUsername(m.username) === cleanUser ||
      (clean.includes('@') && m.email.toLowerCase() === clean)
  );
  if (mgr) {
    const expected =
      state.managerPasswords[normalizeUsername(mgr.username)] ??
      state.managerPasswords[mgr.email.toLowerCase()];
    if (expected && password && password !== expected) {
      throw new Error('Invalid Manager Username or Password. (Hint: demo123 or use a Quick Demo button below.)');
    }
    const user: LocalDemoUser = {
      uid: mgr.authUid || mgr.id,
      username: mgr.username,
      email: mgr.email,
      displayName: mgr.name,
    };
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    notifyAuth();
    return user;
  }

  throw new Error('No local demo account found for that Username. Use a Quick Demo button below to sign in.');
}

export async function signOutLocalDemo(): Promise<void> {
  window.localStorage.removeItem(SESSION_KEY);
  notifyAuth();
}

export function getDemoQuickAccounts(): {
  owners: OwnerAccount[];
  managers: ManagerAccount[];
} {
  const state = readState();
  return {
    owners: state.owners,
    managers: state.managers,
  };
}

function getCurrentActorName(explicit?: string): string {
  const user = getLocalDemoUser();
  return (explicit || user?.displayName || user?.email || 'Staff').trim().slice(0, 120);
}

function getCurrentUid(): string {
  return getLocalDemoUser()?.uid || 'demo_user';
}

function assertOwner() {
  const state = readState();
  const user = getLocalDemoUser();
  const username = normalizeUsername(user?.username || '');
  const email = (user?.email || '').trim().toLowerCase();
  const isOwner = state.owners.some(
    (o) =>
      (username && normalizeUsername(o.username) === username) ||
      (email && o.email.toLowerCase() === email)
  );
  if (!isOwner) {
    throw new Error('Only salon owners can manage branches and managers.');
  }
}

function assertCrudOwner() {
  const user = getLocalDemoUser();
  const username = normalizeUsername(user?.username || '');
  const email = (user?.email || '').trim().toLowerCase();
  if (username !== CRUD_OWNER_USERNAME && email !== OWNER_EMAIL) {
    throw new Error(`Only ${CRUD_OWNER_USERNAME} can create, edit, or delete package data.`);
  }
}

export async function resolveStaffAccess(user: {
  email?: string | null;
  username?: string | null;
}): Promise<StaffAccessResolution> {
  const state = readState();
  const cleanEmail = (user.email ?? '').trim().toLowerCase();
  const cleanUsername = user.username
    ? normalizeUsername(user.username)
    : cleanEmail
    ? emailToUsername(cleanEmail)
    : '';

  const owner = state.owners.find(
    (o) =>
      (cleanUsername && normalizeUsername(o.username) === cleanUsername) ||
      (cleanEmail && o.email.toLowerCase() === cleanEmail)
  );
  if (owner) {
    const ownerUser = normalizeUsername(owner.username);
    const ownerEmail = owner.email.toLowerCase();
    const isCrud =
      ownerUser === CRUD_OWNER_USERNAME || ownerEmail === OWNER_EMAIL;
    return {
      isAuthorized: true,
      isOwner: true,
      isSuperOwner:
        ownerUser === SUPER_OWNER_USERNAME ||
        ownerEmail === SUPER_OWNER_EMAIL ||
        isCrud,
      isCrudOwner: isCrud,
      isManager: true,
      ownerAccount: owner,
      managerAccount: null,
      branchId: DEFAULT_BRANCH_ID,
      branchName: 'All Branches',
      branchDetails: null,
    };
  }
  const mgr = state.managers.find(
    (m) =>
      (cleanUsername && normalizeUsername(m.username) === cleanUsername) ||
      (cleanEmail && m.email.toLowerCase() === cleanEmail)
  );
  if (mgr) {
    const branchId = mgr.branchId || DEFAULT_BRANCH_ID;
    const branchDetails = state.branches.find((b) => b.id === branchId) || null;
    return {
      isAuthorized: true,
      isOwner: false,
      isSuperOwner: false,
      isCrudOwner: false,
      isManager: true,
      ownerAccount: null,
      managerAccount: mgr,
      branchId,
      branchName: branchDetails?.name || mgr.branchName || DEFAULT_BRANCH_NAME,
      branchDetails,
    };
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

export function subscribeBranches(onData: (items: SalonBranch[]) => void): () => void {
  const emit = () => {
    const list = [...readState().branches].sort((a, b) => a.name.localeCompare(b.name));
    onData(list);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export function subscribeBranchById(
  branchId: string,
  onData: (branch: SalonBranch | null) => void
): () => void {
  const emit = () => {
    const match = readState().branches.find((b) => b.id === branchId) || null;
    onData(match);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export function subscribeSoldPackages(
  onData: (items: SoldPackage[]) => void,
  _onError?: (err: Error) => void,
  branchId?: string
): () => void {
  const emit = () => {
    const raw = readState().soldPackages;
    const filtered = branchId
      ? raw.filter((sp) => sp.branchId === branchId)
      : raw;
    const sorted = [...filtered].sort(compareSoldPackagesNewestFirst);
    onData(sorted);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export function subscribeCustomers(
  onData: (items: Customer[]) => void,
  _onError?: (err: Error) => void,
  branchId?: string
): () => void {
  const emit = () => {
    const raw = readState().customers;
    const filtered = branchId ? raw.filter((c) => c.branchId === branchId) : raw;
    onData([...filtered]);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export function subscribePackages(onData: (items: PackageTemplate[]) => void): () => void {
  const emit = () => onData([...readState().packages]);
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export function subscribeManagers(onData: (items: ManagerAccount[]) => void): () => void {
  const emit = () => {
    const sorted = [...readState().managers].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    onData(sorted);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export function subscribeOwners(onData: (items: OwnerAccount[]) => void): () => void {
  const emit = () => {
    const sorted = [...readState().owners].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    onData(sorted);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
}

export async function fetchSoldPackageServices(
  soldPackageId: string
): Promise<SoldServiceItem[]> {
  const sp = readState().soldPackages.find((p) => p.id === soldPackageId);
  return sp ? [...sp.services] : [];
}

export async function fetchSoldPackagesWithServices(
  soldPackages: SoldPackage[]
): Promise<SoldPackage[]> {
  const state = readState();
  return soldPackages.map((sp) => {
    const match = state.soldPackages.find((p) => p.id === sp.id);
    return match ? { ...match, services: [...match.services] } : sp;
  });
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
  assertOwner();
  const state = readState();
  const branchName = payload.name.trim().slice(0, 120);
  const branchId = (payload.id?.trim() || makeBranchId(branchName)).slice(0, 120);
  const cleanLogo = (payload.logoDataUrl || '').trim().slice(0, 120000);
  const branch: SalonBranch = {
    id: branchId,
    name: branchName,
    code: (payload.code?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || '').slice(0, 16),
    address: (payload.address?.trim() || '').slice(0, 300),
    phone: (payload.phone?.trim() || '').slice(0, 20),
    gstin: (payload.gstin?.trim().toUpperCase() || '').slice(0, 30),
    ...(cleanLogo ? { logoDataUrl: cleanLogo } : {}),
    createdAt: new Date().toISOString(),
    createdBy: getCurrentUid(),
  };
  persistState({ ...state, branches: [...state.branches, branch] });
  notifyData();
  return branch;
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
  assertOwner();
  const state = readState();
  const branchName = payload.name.trim().slice(0, 120);
  const nextBranches = state.branches.map((b) =>
    b.id === branchId
      ? {
          ...b,
          name: branchName,
          code: (payload.code?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || '').slice(0, 16),
          address: (payload.address?.trim() || '').slice(0, 300),
          phone: (payload.phone?.trim() || '').slice(0, 20),
          gstin: (payload.gstin?.trim().toUpperCase() || '').slice(0, 30),
          ...(payload.logoDataUrl !== undefined
            ? { logoDataUrl: payload.logoDataUrl.trim().slice(0, 120000) }
            : {}),
          updatedAt: new Date().toISOString(),
          updatedBy: getCurrentUid(),
        }
      : b
  );
  // Keep cached branchName in sync on managers and soldPackages for clarity
  const nextManagers = state.managers.map((m) =>
    m.branchId === branchId ? { ...m, branchName } : m
  );
  const nextSold = state.soldPackages.map((sp) =>
    sp.branchId === branchId ? { ...sp, branchName } : sp
  );
  persistState({
    ...state,
    branches: nextBranches,
    managers: nextManagers,
    soldPackages: nextSold,
  });
  notifyData();
}

export async function deleteBranchInFirestore(branchId: string): Promise<void> {
  assertOwner();
  const state = readState();
  persistState({
    ...state,
    branches: state.branches.filter((b) => b.id !== branchId),
  });
  notifyData();
}

export async function createManagerInFirestore(payload: {
  name: string;
  mobileNo: string;
  username: string;
  password: string;
  branchId?: string;
  branchName?: string;
}): Promise<ManagerAccount> {
  assertOwner();
  const state = readState();
  const cleanUsername = normalizeUsername(payload.username);
  if (!isValidUsername(cleanUsername)) {
    throw new Error('Username must be 3–32 characters using letters, numbers, _ or - only.');
  }
  if (
    state.managers.some((m) => normalizeUsername(m.username) === cleanUsername) ||
    state.owners.some((o) => normalizeUsername(o.username) === cleanUsername)
  ) {
    throw new Error('This username is already taken. Please choose a different username.');
  }
  const syntheticEmail = usernameToAuthEmail(cleanUsername);
  const mgr: ManagerAccount = {
    id: cleanUsername,
    name: payload.name.trim(),
    mobileNo: normalizeMobile(payload.mobileNo),
    username: cleanUsername,
    email: syntheticEmail,
    branchId: payload.branchId || DEFAULT_BRANCH_ID,
    branchName: payload.branchName || DEFAULT_BRANCH_NAME,
    authUid: makeId('mgr'),
    createdAt: new Date().toISOString(),
    createdBy: getCurrentUid(),
  };
  persistState({
    ...state,
    managers: [mgr, ...state.managers],
    managerPasswords: {
      ...state.managerPasswords,
      [cleanUsername]: payload.password,
      [syntheticEmail]: payload.password,
    },
  });
  notifyData();
  return mgr;
}

export async function updateManagerBranchInFirestore(
  managerId: string,
  branch: BranchRef
): Promise<void> {
  assertOwner();
  const state = readState();
  persistState({
    ...state,
    managers: state.managers.map((m) =>
      m.id === managerId
        ? { ...m, branchId: branch.id, branchName: branch.name }
        : m
    ),
  });
  notifyData();
}

export async function createOwnerInFirestore(payload: {
  name: string;
  mobileNo: string;
  username: string;
  password: string;
}): Promise<OwnerAccount> {
  const state = readState();
  const cleanUsername = normalizeUsername(payload.username);
  if (!isValidUsername(cleanUsername)) {
    throw new Error('Username must be 3–32 characters using letters, numbers, _ or - only.');
  }
  if (
    state.owners.some((o) => normalizeUsername(o.username) === cleanUsername) ||
    state.managers.some((m) => normalizeUsername(m.username) === cleanUsername)
  ) {
    throw new Error('This username is already taken. Please choose a different username.');
  }
  const syntheticEmail = usernameToAuthEmail(cleanUsername);
  const own: OwnerAccount = {
    id: cleanUsername,
    name: payload.name.trim(),
    mobileNo: normalizeMobile(payload.mobileNo),
    username: cleanUsername,
    email: syntheticEmail,
    authUid: makeId('own'),
    createdAt: new Date().toISOString(),
    createdBy: getCurrentUid(),
  };
  persistState({
    ...state,
    owners: [own, ...state.owners],
    ownerPasswords: {
      ...state.ownerPasswords,
      [cleanUsername]: payload.password,
      [syntheticEmail]: payload.password,
    },
  });
  notifyData();
  return own;
}

export async function deleteOwnerInFirestore(ownerId: string): Promise<void> {
  const state = readState();
  persistState({
    ...state,
    owners: state.owners.filter((o) => o.id !== ownerId),
  });
  notifyData();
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
  const state = readState();
  const uid = getCurrentUid();
  const actorName = getCurrentActorName(payload.actorName);
  const branchId = payload.branch?.id || DEFAULT_BRANCH_ID;
  const branchName = payload.branch?.name || DEFAULT_BRANCH_NAME;
  const branchCode = normalizeBranchCode(payload.branch?.code) || 'SLN';
  const normalizedMobile = normalizeMobile(payload.customerMobileNo);
  const customerId = makeBranchCustomerId(branchId, normalizedMobile);
  const cleanName = payload.customerName.trim() || 'Customer';
  const pkgId = `pkg_${Math.round(payload.payAmount)}_${Math.round(payload.getAmount)}`;
  const soldId = makeId('sold');
  const branchSold = (existingSoldPackages.length ? existingSoldPackages : state.soldPackages).filter(
    (sp) => (sp.branchId || DEFAULT_BRANCH_ID) === branchId
  );
  const branchRegular = (
    payload.existingRegularInvoices?.length ? payload.existingRegularInvoices : state.regularInvoices
  ).filter((ri) => (ri.branchId || DEFAULT_BRANCH_ID) === branchId);
  const receiptNo = getNextReceiptNo([...branchSold, ...branchRegular], branchCode);
  const nowIso = new Date().toISOString();
  const assignedAt = payload.date ? buildTimestampForDate(payload.date) : nowIso;

  const nextCustomers = [...state.customers];
  const custIdx = nextCustomers.findIndex((c) => c.id === customerId);
  if (custIdx === -1) {
    nextCustomers.push({
      id: customerId,
      mobileNo: normalizedMobile,
      name: cleanName,
      branchId,
      branchName,
      createdAt: nowIso,
      createdBy: uid,
    });
  } else if (cleanName && cleanName !== nextCustomers[custIdx].name) {
    nextCustomers[custIdx] = { ...nextCustomers[custIdx], name: cleanName };
  }

  const nextPackages = state.packages.some((p) => p.id === pkgId)
    ? state.packages
    : [
        ...state.packages,
        {
          id: pkgId,
          code: `Pay ${Math.round(payload.payAmount)} Get ${Math.round(payload.getAmount)}`,
          packageValue: payload.payAmount,
          serviceValue: payload.getAmount,
          createdAt: nowIso,
          createdBy: uid,
        },
      ];

  const branchMeta = state.branches.find((b) => b.id === branchId);
  const services: SoldServiceItem[] =
    payload.servicesValue > 0
      ? [
          {
            id: makeId('srv'),
            serviceName: 'Initial Services Availed',
            priceInclGst: payload.servicesValue,
            date: payload.date,
            createdAt: nowIso,
            createdBy: uid,
            createdByName: actorName,
            updatedBy: uid,
            updatedByName: actorName,
            updatedAt: nowIso,
            invoice: {
              customerName: cleanName,
              customerMobileNo: normalizedMobile,
              receiptNo,
              packageName: formatPackagePayGetLabel(
                payload.payAmount,
                payload.getAmount
              ),
              previousBalance: payload.getAmount,
              servicesValueUsed: payload.servicesValue,
              balanceServicesValue: payload.getAmount - payload.servicesValue,
              latestServiceAmount: payload.servicesValue,
              date: payload.date,
              actionType: 'assigned',
              branchId,
              branchName: payload.branch?.name || branchMeta?.name || branchName,
              branchAddress: payload.branch?.address ?? branchMeta?.address,
              branchPhone: payload.branch?.phone ?? branchMeta?.phone,
              branchGstin: payload.branch?.gstin ?? branchMeta?.gstin,
              savedAt: nowIso,
            },
          },
        ]
      : [];

  const createdSold: SoldPackage = {
    id: soldId,
    receiptNo,
    branchId,
    branchName,
    customerId,
    customerMobileNo: normalizedMobile,
    customerName: cleanName,
    packageId: pkgId,
    packageValue: payload.payAmount,
    serviceValue: payload.getAmount,
    servicesUsedTotal: payload.servicesValue,
    servicesCount: services.length,
    services,
    assignedAt,
    createdBy: uid,
    createdByName: actorName,
    updatedBy: uid,
    updatedByName: actorName,
    updatedAt: nowIso,
  };

  persistState({
    ...state,
    customers: nextCustomers,
    packages: nextPackages,
    soldPackages: [createdSold, ...state.soldPackages],
  });
  notifyData();
  return { receiptNo, soldId };
}

export async function updateSoldPackageServiceInFirestore(
  soldPackageId: string,
  newServicesAmount: number,
  date: string,
  actorNameInput?: string,
  branchRef?: BranchRef
): Promise<{ previousBalance: number; nextUsed: number; nextBalance: number }> {
  const state = readState();
  const uid = getCurrentUid();
  const actorName = getCurrentActorName(actorNameInput);
  const nowIso = new Date().toISOString();

  const target = state.soldPackages.find((sp) => sp.id === soldPackageId);
  if (!target) {
    throw new Error('Sold package record not found.');
  }

  const branchMeta = state.branches.find(
    (b) => b.id === (branchRef?.id || target.branchId)
  );
  const previousBalance = target.serviceValue - target.servicesUsedTotal;
  const nextUsed = target.servicesUsedTotal + newServicesAmount;
  const nextBalance = target.serviceValue - nextUsed;
  const newService: SoldServiceItem = {
    id: makeId('srv'),
    serviceName: `Service Visit (${formatDateShort(date)})`,
    priceInclGst: newServicesAmount,
    date,
    createdAt: nowIso,
    createdBy: uid,
    createdByName: actorName,
    updatedBy: uid,
    updatedByName: actorName,
    updatedAt: nowIso,
    invoice: {
      customerName: target.customerName,
      customerMobileNo: target.customerMobileNo,
      receiptNo: target.receiptNo,
      packageName: formatPackagePayGetLabel(
        target.packageValue,
        target.serviceValue
      ),
      previousBalance,
      servicesValueUsed: nextUsed,
      balanceServicesValue: nextBalance,
      latestServiceAmount: newServicesAmount,
      date,
      actionType: 'updated',
      branchId: branchRef?.id || target.branchId || branchMeta?.id,
      branchName: branchRef?.name || target.branchName || branchMeta?.name,
      branchAddress: branchRef?.address ?? branchMeta?.address,
      branchPhone: branchRef?.phone ?? branchMeta?.phone,
      branchGstin: branchRef?.gstin ?? branchMeta?.gstin,
      savedAt: nowIso,
    },
  };

  persistState({
    ...state,
    soldPackages: state.soldPackages.map((sp) =>
      sp.id === soldPackageId
        ? {
            ...sp,
            servicesUsedTotal: nextUsed,
            servicesCount: sp.services.length + 1,
            services: [...sp.services, newService],
            updatedBy: uid,
            updatedByName: actorName,
            updatedAt: nowIso,
          }
        : sp
    ),
  });
  notifyData();
  return { previousBalance, nextUsed, nextBalance };
}

export async function importSoldPackagesInFirestore(
  _existingCustomers: Customer[],
  _existingPackages: PackageTemplate[],
  _existingSoldPackages: SoldPackage[],
  items: ImportedPackageInput[],
  actorNameInput?: string,
  branches: SalonBranch[] = [],
  defaultBranch: BranchRef = { id: DEFAULT_BRANCH_ID, name: DEFAULT_BRANCH_NAME, code: 'SLN' },
  allowOverwrite = true
): Promise<{ importedCount: number; activeCount: number; closedCount: number; skippedCount: number }> {
  const state = readState();
  const uid = getCurrentUid();
  const actorName = getCurrentActorName(actorNameInput);
  const nowIso = new Date().toISOString();

  const nextCustomers = [...state.customers];
  const nextPackages = [...state.packages];
  const nextSold = [...state.soldPackages];

  let activeCount = 0;
  let closedCount = 0;
  let importedCount = 0;
  let skippedCount = 0;

  const resolveBranch = (label?: string): BranchRef => {
    const cleaned = (label || '').trim().toLowerCase();
    if (!cleaned) return defaultBranch;
    const matched = branches.find(
      (b) =>
        b.id.toLowerCase() === cleaned ||
        b.name.toLowerCase() === cleaned ||
        (b.code && b.code.toLowerCase() === cleaned) ||
        b.name.toLowerCase().includes(cleaned)
    );
    return matched ? { id: matched.id, name: matched.name, code: matched.code } : defaultBranch;
  };

  items.forEach((item, index) => {
    const branch = resolveBranch(item.branchName);
    const mobile = normalizeMobile(item.customerMobileNo);
    const cleanName = (item.customerName.trim() || 'Customer').slice(0, 120);
    const customerId = makeBranchCustomerId(branch.id, mobile);
    const pkgId = `pkg_${Math.round(item.packageValue)}_${Math.round(item.serviceValue)}`;
    const cleanReceipt = item.receiptNo?.trim().slice(0, 40);
    const existingIdx = cleanReceipt
      ? nextSold.findIndex(
          (sp) =>
            (sp.branchId || DEFAULT_BRANCH_ID) === branch.id &&
            sp.receiptNo.toLowerCase() === cleanReceipt.toLowerCase() &&
            sp.customerMobileNo === mobile
        )
      : -1;

    if (existingIdx >= 0 && !allowOverwrite) {
      skippedCount += 1;
      return;
    }

    const used = sumServicesTotal(item.services);
    if (item.serviceValue - used <= 0 || item.serviceValue <= 0) closedCount += 1;
    else activeCount += 1;
    importedCount += 1;

    if (!nextCustomers.some((c) => c.id === customerId)) {
      nextCustomers.push({
        id: customerId,
        mobileNo: mobile,
        name: cleanName,
        branchId: branch.id,
        branchName: branch.name,
        createdAt: item.assignedAt || nowIso,
        createdBy: uid,
      });
    }
    if (!nextPackages.some((p) => p.id === pkgId)) {
      nextPackages.push({
        id: pkgId,
        code: `Pay ${Math.round(item.packageValue)} Get ${Math.round(item.serviceValue)}`,
        packageValue: item.packageValue,
        serviceValue: item.serviceValue,
        createdAt: item.assignedAt || nowIso,
        createdBy: uid,
      });
    }

    const servicesWithMeta: SoldServiceItem[] = item.services.map((srv, sIdx) => ({
      ...srv,
      id: srv.id || `srv_imp_${Date.now()}_${index}_${sIdx}`,
      createdAt: nowIso,
      createdBy: uid,
      createdByName: actorName,
      updatedBy: uid,
      updatedByName: actorName,
      updatedAt: nowIso,
    }));

    if (existingIdx >= 0) {
      nextSold[existingIdx] = {
        ...nextSold[existingIdx],
        branchId: branch.id,
        branchName: branch.name,
        customerId,
        customerName: cleanName,
        packageId: pkgId,
        packageValue: item.packageValue,
        serviceValue: item.serviceValue,
        servicesUsedTotal: used,
        servicesCount: servicesWithMeta.length,
        services: servicesWithMeta,
        assignedAt: item.assignedAt,
        updatedBy: uid,
        updatedByName: actorName,
        updatedAt: nowIso,
      };
    } else {
      const branchSold = nextSold.filter(
        (sp) => (sp.branchId || DEFAULT_BRANCH_ID) === branch.id
      );
      nextSold.unshift({
        id: `${makeId('sold_imp')}_${index}`,
        receiptNo: cleanReceipt || getNextReceiptNo(branchSold, branch.code || 'SLN'),
        branchId: branch.id,
        branchName: branch.name,
        customerId,
        customerMobileNo: mobile,
        customerName: cleanName,
        packageId: pkgId,
        packageValue: item.packageValue,
        serviceValue: item.serviceValue,
        servicesUsedTotal: used,
        servicesCount: servicesWithMeta.length,
        services: servicesWithMeta,
        assignedAt: item.assignedAt,
        createdBy: uid,
        createdByName: actorName,
        updatedBy: uid,
        updatedByName: actorName,
        updatedAt: nowIso,
      });
    }
  });

  persistState({
    ...state,
    customers: nextCustomers,
    packages: nextPackages,
    soldPackages: nextSold,
  });
  notifyData();
  return { importedCount, activeCount, closedCount, skippedCount };
}

export async function updateSoldPackageByOwnerInFirestore(
  soldPackageId: string,
  input: OwnerUpdateSoldPackageInput,
  actorNameInput?: string
): Promise<void> {
  assertCrudOwner();
  const state = readState();
  const uid = getCurrentUid();
  const actorName = getCurrentActorName(actorNameInput);
  const nowIso = new Date().toISOString();

  const existing = state.soldPackages.find((sp) => sp.id === soldPackageId);
  if (!existing) {
    throw new Error('Package record no longer exists.');
  }

  const branchId = input.branchId || existing.branchId || DEFAULT_BRANCH_ID;
  const branchName = input.branchName || existing.branchName || DEFAULT_BRANCH_NAME;
  const cleanMobile = normalizeMobile(input.customerMobileNo);
  const cleanName = input.customerName.trim() || 'Customer';
  const customerId = makeBranchCustomerId(branchId, cleanMobile);
  const pkgId = `pkg_${Math.round(input.packageValue)}_${Math.round(input.serviceValue)}`;
  const existingYmd = parseDateToYmd(existing.assignedAt) || '';
  const assignedAt =
    input.assignedDate && input.assignedDate !== existingYmd
      ? buildTimestampForDate(input.assignedDate)
      : existing.assignedAt;

  const updatedServices: SoldServiceItem[] = input.services.map((srv, idx) => {
    const prev = srv.id ? existing.services.find((s) => s.id === srv.id) : undefined;
    return {
      id: srv.id || `${makeId('srv')}_${idx}`,
      serviceName: srv.serviceName.trim() || 'Service Visit',
      priceInclGst: Number.isFinite(srv.priceInclGst) ? srv.priceInclGst : 0,
      date: srv.date || input.assignedDate,
      createdAt: prev?.createdAt || nowIso,
      createdBy: prev?.createdBy || uid,
      createdByName: prev?.createdByName || actorName,
      updatedBy: uid,
      updatedByName: actorName,
      updatedAt: nowIso,
      ...(prev?.invoice ? { invoice: prev.invoice } : {}),
    };
  });

  const nextCustomers = [...state.customers];
  if (!nextCustomers.some((c) => c.id === customerId)) {
    nextCustomers.push({
      id: customerId,
      mobileNo: cleanMobile,
      name: cleanName,
      branchId,
      branchName,
      createdAt: nowIso,
      createdBy: uid,
    });
  }

  const nextPackages = state.packages.some((p) => p.id === pkgId)
    ? state.packages
    : [
        ...state.packages,
        {
          id: pkgId,
          code: `Pay ${Math.round(input.packageValue)} Get ${Math.round(input.serviceValue)}`,
          packageValue: input.packageValue,
          serviceValue: input.serviceValue,
          createdAt: nowIso,
          createdBy: uid,
        },
      ];

  const servicesUsedTotal = sumServicesTotal(updatedServices);

  persistState({
    ...state,
    customers: nextCustomers,
    packages: nextPackages,
    soldPackages: state.soldPackages.map((sp) =>
      sp.id === soldPackageId
        ? {
            ...sp,
            receiptNo: input.receiptNo.trim() || sp.receiptNo,
            branchId,
            branchName,
            customerId,
            customerMobileNo: cleanMobile,
            customerName: cleanName,
            packageId: pkgId,
            packageValue: input.packageValue,
            serviceValue: input.serviceValue,
            servicesUsedTotal,
            servicesCount: updatedServices.length,
            services: updatedServices,
            assignedAt,
            updatedBy: uid,
            updatedByName: actorName,
            updatedAt: nowIso,
          }
        : sp
    ),
  });
  notifyData();
}

export async function assignLegacyRecordsToBranchInFirestore(
  targetBranch: BranchRef,
  _soldPackages: SoldPackage[],
  _customers: Customer[],
  _managers: ManagerAccount[],
  actorNameInput?: string
): Promise<{ updatedPackages: number; updatedCustomers: number; updatedManagers: number }> {
  assertCrudOwner();
  const state = readState();
  const uid = getCurrentUid();
  const actorName = getCurrentActorName(actorNameInput);
  const nowIso = new Date().toISOString();

  let updatedPackages = 0;
  let updatedCustomers = 0;
  let updatedManagers = 0;

  const nextManagers = state.managers.map((m) => {
    if (!m.branchId) {
      updatedManagers += 1;
      return { ...m, branchId: targetBranch.id, branchName: targetBranch.name };
    }
    return m;
  });
  const nextCustomers = state.customers.map((c) => {
    if (!c.branchId) {
      updatedCustomers += 1;
      return { ...c, branchId: targetBranch.id, branchName: targetBranch.name };
    }
    return c;
  });
  const nextSold = state.soldPackages.map((sp) => {
    if (!sp.branchId) {
      updatedPackages += 1;
      return {
        ...sp,
        branchId: targetBranch.id,
        branchName: targetBranch.name,
        updatedBy: uid,
        updatedByName: actorName,
        updatedAt: nowIso,
      };
    }
    return sp;
  });

  persistState({
    ...state,
    managers: nextManagers,
    customers: nextCustomers,
    soldPackages: nextSold,
  });
  notifyData();
  return { updatedPackages, updatedCustomers, updatedManagers };
}

export async function applyInvoiceRenumberPlanInFirestore(
  items: InvoiceRenumberPlanItem[],
  actorNameInput?: string
): Promise<{ updatedPackages: number; updatedRegular: number }> {
  assertCrudOwner();
  const state = readState();
  const uid = getCurrentUid();
  const actorName = getCurrentActorName(actorNameInput);
  const nowIso = new Date().toISOString();

  const pkgMap = new Map<string, string>();
  const regMap = new Map<string, string>();
  for (const item of items) {
    if (item.kind === 'package') pkgMap.set(item.id, item.newReceiptNo);
    else regMap.set(item.id, item.newReceiptNo);
  }

  let updatedPackages = 0;
  let updatedRegular = 0;

  const nextSold = state.soldPackages.map((sp) => {
    const nextNo = pkgMap.get(sp.id);
    if (!nextNo) return sp;
    updatedPackages += 1;
    return {
      ...sp,
      receiptNo: nextNo,
      updatedBy: uid,
      updatedByName: actorName,
      updatedAt: nowIso,
    };
  });

  const nextRegular = (state.regularInvoices || []).map((ri) => {
    const nextNo = regMap.get(ri.id);
    if (!nextNo) return ri;
    updatedRegular += 1;
    return {
      ...ri,
      receiptNo: nextNo,
      updatedBy: uid,
      updatedByName: actorName,
      updatedAt: nowIso,
    };
  });

  persistState({
    ...state,
    soldPackages: nextSold,
    regularInvoices: nextRegular,
  });
  notifyData();
  return { updatedPackages, updatedRegular };
}

export async function deleteSoldPackageInFirestore(
  soldPackageId: string
): Promise<void> {
  assertCrudOwner();
  const state = readState();
  persistState({
    ...state,
    soldPackages: state.soldPackages.filter((sp) => sp.id !== soldPackageId),
  });
  notifyData();
}

export function subscribeRegularInvoices(
  onData: (items: RegularInvoice[]) => void,
  _onError?: (err: Error) => void,
  branchId?: string
): () => void {
  const emit = () => {
    const raw = readState().regularInvoices || [];
    const filtered = branchId
      ? raw.filter((ri) => ri.branchId === branchId)
      : raw;
    const sorted = [...filtered].sort(compareRegularInvoicesNewestFirst);
    onData(sorted);
  };
  listeners.add(emit);
  emit();
  return () => {
    listeners.delete(emit);
  };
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
  const state = readState();
  const uid = getCurrentUid();
  const actorName = getCurrentActorName(payload.actorName);
  const branchId = payload.branch?.id || DEFAULT_BRANCH_ID;
  const branchName = payload.branch?.name || DEFAULT_BRANCH_NAME;
  const branchCode = normalizeBranchCode(payload.branch?.code) || 'SLN';
  const normalizedMobile = normalizeMobile(payload.customerMobileNo);
  const cleanName = payload.customerName.trim() || 'Customer';
  const customerId = makeBranchCustomerId(branchId, normalizedMobile);
  const invoiceId = makeId('reg');
  const branchSold = (existingSoldPackages.length ? existingSoldPackages : state.soldPackages).filter(
    (sp) => (sp.branchId || DEFAULT_BRANCH_ID) === branchId
  );
  const branchRegular = (
    existingRegularInvoices.length ? existingRegularInvoices : state.regularInvoices
  ).filter((ri) => (ri.branchId || DEFAULT_BRANCH_ID) === branchId);
  const receiptNo = getNextReceiptNo([...branchSold, ...branchRegular], branchCode);
  const nowIso = new Date().toISOString();

  const nextCustomers = [...state.customers];
  const custIdx = nextCustomers.findIndex((c) => c.id === customerId);
  if (custIdx === -1) {
    nextCustomers.push({
      id: customerId,
      mobileNo: normalizedMobile,
      name: cleanName,
      branchId,
      branchName,
      createdAt: nowIso,
      createdBy: uid,
    });
  } else if (cleanName && cleanName !== nextCustomers[custIdx].name) {
    nextCustomers[custIdx] = { ...nextCustomers[custIdx], name: cleanName };
  }

  const created: RegularInvoice = {
    id: invoiceId,
    receiptNo,
    branchId,
    branchName,
    customerId,
    customerMobileNo: normalizedMobile,
    customerName: cleanName,
    serviceValue: payload.serviceValue,
    date: payload.date,
    createdAt: nowIso,
    createdBy: uid,
    createdByName: actorName,
    updatedBy: uid,
    updatedByName: actorName,
    updatedAt: nowIso,
  };

  persistState({
    ...state,
    customers: nextCustomers,
    regularInvoices: [created, ...(state.regularInvoices || [])],
  });
  notifyData();
  return created;
}

export async function updateRegularInvoiceInFirestore(
  invoiceId: string,
  input: OwnerUpdateRegularInvoiceInput,
  actorNameInput?: string
): Promise<void> {
  assertCrudOwner();
  const state = readState();
  const uid = getCurrentUid();
  const actorName = getCurrentActorName(actorNameInput);
  const nowIso = new Date().toISOString();
  const existing = (state.regularInvoices || []).find((ri) => ri.id === invoiceId);
  if (!existing) {
    throw new Error('Regular invoice record no longer exists.');
  }
  const branchId = input.branchId || existing.branchId || DEFAULT_BRANCH_ID;
  const branchName = input.branchName || existing.branchName || DEFAULT_BRANCH_NAME;
  const cleanMobile = normalizeMobile(input.customerMobileNo);
  const cleanName = input.customerName.trim() || 'Customer';
  const customerId = makeBranchCustomerId(branchId, cleanMobile);

  const nextCustomers = [...state.customers];
  if (!nextCustomers.some((c) => c.id === customerId)) {
    nextCustomers.push({
      id: customerId,
      mobileNo: cleanMobile,
      name: cleanName,
      branchId,
      branchName,
      createdAt: nowIso,
      createdBy: uid,
    });
  }

  persistState({
    ...state,
    customers: nextCustomers,
    regularInvoices: (state.regularInvoices || []).map((ri) =>
      ri.id === invoiceId
        ? {
            ...ri,
            receiptNo: input.receiptNo.trim() || ri.receiptNo,
            branchId,
            branchName,
            customerId,
            customerMobileNo: cleanMobile,
            customerName: cleanName,
            serviceValue: input.serviceValue,
            date: input.date || ri.date,
            updatedBy: uid,
            updatedByName: actorName,
            updatedAt: nowIso,
          }
        : ri
    ),
  });
  notifyData();
}

export async function deleteRegularInvoiceInFirestore(
  invoiceId: string
): Promise<void> {
  assertCrudOwner();
  const state = readState();
  persistState({
    ...state,
    regularInvoices: (state.regularInvoices || []).filter((ri) => ri.id !== invoiceId),
  });
  notifyData();
}

