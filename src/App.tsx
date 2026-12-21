import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  CheckCircle2,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  ReceiptText,
  Scissors,
  ShieldCheck,
  UserCog,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { BranchesView } from './components/BranchesView';
import {
  CachedPackageServicesEntry,
  CustomerPerformanceView,
} from './components/CustomerPerformanceView';
import { LoginScreen } from './components/LoginScreen';
import { ManagerPortal } from './components/ManagerPortal';
import { ManagersView } from './components/ManagersView';
import { OwnerDashboardView } from './components/OwnerDashboardView';
import { OwnerRegularBillsView } from './components/OwnerRegularBillsView';
import { OwnersView } from './components/OwnersView';
import { ServiceHistoryModal } from './components/ServiceHistoryModal';
import { auth, emailToUsername } from './firebase';
import { USE_LOCAL_MOCK_DATA } from './data/dataMode';
import {
  LocalDemoUser,
  signOutLocalDemo,
  subscribeLocalAuth,
} from './data/localMockStore';
import {
  assignLegacyRecordsToBranchInFirestore,
  BranchRef,
  createBranchInFirestore,
  createManagerInFirestore,
  createOwnerInFirestore,
  createRegularInvoiceInFirestore,
  deleteBranchInFirestore,
  deleteOwnerInFirestore,
  deleteRegularInvoiceInFirestore,
  deleteSoldPackageInFirestore,
  importSoldPackagesInFirestore,
  OwnerUpdateRegularInvoiceInput,
  OwnerUpdateSoldPackageInput,
  quickAssignPackageInFirestore,
  resolveStaffAccess,
  StaffAccessResolution,
  subscribeBranches,
  subscribeCustomers,
  subscribeManagers,
  subscribeOwners,
  subscribePackages,
  subscribeRegularInvoices,
  subscribeSoldPackages,
  updateBranchInFirestore,
  updateManagerBranchInFirestore,
  updateRegularInvoiceInFirestore,
  updateSoldPackageByOwnerInFirestore,
  updateSoldPackageServiceInFirestore,
} from './data/salonDataClient';
import {
  DEFAULT_BRANCH_ID,
  DEFAULT_BRANCH_NAME,
  ImportedPackageInput,
} from './data/salonStore';
import {
  ManagerSession,
  OwnerAccount,
  OwnerSidebarTab,
  SalonBranch,
  SalonDatabaseState,
  SoldPackage,
  UserRole,
} from './types/salon';

const EMPTY_DB: SalonDatabaseState = {
  branches: [],
  packages: [],
  customers: [],
  managers: [],
  owners: [],
  soldPackages: [],
  regularInvoices: [],
};

type AppAuthUser = {
  uid: string;
  username?: string | null;
  email: string | null;
  displayName: string | null;
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<AppAuthUser | null>(null);
  const [staffAccess, setStaffAccess] = useState<StaffAccessResolution | null>(null);
  const [isResolvingAccess, setIsResolvingAccess] = useState(false);
  const [authError, setAuthError] = useState('');

  const [preferredRole, setPreferredRole] = useState<UserRole>('manager');

  const [db, setDb] = useState<SalonDatabaseState>(EMPTY_DB);
  const [activeTab, setActiveTab] = useState<OwnerSidebarTab>('dashboard');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const [selectedHistoryPackage, setSelectedHistoryPackage] =
    useState<SoldPackage | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<Error | null>(null);
  const packageServicesCacheRef = useRef<Map<string, CachedPackageServicesEntry>>(
    new Map()
  );

  useEffect(() => {
    packageServicesCacheRef.current.clear();
  }, [firebaseUser?.uid]);

  if (syncError) {
    throw syncError;
  }

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    if (USE_LOCAL_MOCK_DATA) {
      return subscribeLocalAuth((localUser: LocalDemoUser | null) => {
        setFirebaseUser(localUser);
        setAuthReady(true);
        if (!localUser) {
          setStaffAccess(null);
          setDb(EMPTY_DB);
          setAuthError('');
          setIsResolvingAccess(false);
        }
      });
    }

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setStaffAccess(null);
        setDb(EMPTY_DB);
        setAuthError('');
        setIsResolvingAccess(false);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    let cancelled = false;
    setIsResolvingAccess(true);
    setAuthError('');

    resolveStaffAccess(firebaseUser)
      .then((access) => {
        if (cancelled) return;
        setStaffAccess(access);
      })
      .catch((err) => {
        if (cancelled) return;
        setAuthError(
          err instanceof Error ? err.message : 'Unable to verify account permissions.'
        );
        setStaffAccess({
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
        });
      })
      .finally(() => {
        if (!cancelled) {
          setIsResolvingAccess(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser]);

  // Auth-gated live Firestore subscriptions
  const isAuthorized = Boolean(authReady && firebaseUser && staffAccess?.isAuthorized);
  const isOwnerUser = Boolean(staffAccess?.isOwner);
  const isSuperOwner = Boolean(isOwnerUser && staffAccess?.isSuperOwner);
  const canCrud = Boolean(isOwnerUser && staffAccess?.isCrudOwner);

  useEffect(() => {
    if (!isSuperOwner && activeTab === 'owners') {
      setActiveTab('dashboard');
    }
  }, [isSuperOwner, activeTab]);

  const managerBranchScope =
    isAuthorized && !isOwnerUser ? staffAccess?.branchId || DEFAULT_BRANCH_ID : undefined;

  useEffect(() => {
    if (!isAuthorized) return;

    const unsubSold = subscribeSoldPackages(
      (soldPackages) => {
        setDb((prev) => ({ ...prev, soldPackages }));
      },
      setSyncError,
      managerBranchScope
    );
    const unsubRegular = subscribeRegularInvoices(
      (regularInvoices) => {
        setDb((prev) => ({ ...prev, regularInvoices }));
      },
      setSyncError,
      managerBranchScope
    );
    const unsubCust = subscribeCustomers(
      (customers) => {
        setDb((prev) => ({ ...prev, customers }));
      },
      setSyncError,
      managerBranchScope
    );
    const unsubPkg = subscribePackages(
      (packages) => {
        setDb((prev) => ({ ...prev, packages }));
      },
      setSyncError
    );
    const unsubBranches = isOwnerUser
      ? subscribeBranches(
          (branches) => {
            setDb((prev) => ({ ...prev, branches }));
          },
          setSyncError
        )
      : () => {};
    const unsubMgr = isOwnerUser
      ? subscribeManagers(
          (managers) => {
            setDb((prev) => ({ ...prev, managers }));
          },
          setSyncError
        )
      : () => {};
    const unsubOwn = isSuperOwner
      ? subscribeOwners(
          (owners) => {
            setDb((prev) => ({ ...prev, owners }));
          },
          setSyncError
        )
      : () => {};

    return () => {
      unsubSold();
      unsubRegular();
      unsubCust();
      unsubPkg();
      unsubBranches();
      unsubMgr();
      unsubOwn();
    };
  }, [isAuthorized, isOwnerUser, isSuperOwner, managerBranchScope]);

  const handleLogout = async () => {
    setIsMobileSidebarOpen(false);
    setSelectedHistoryPackage(null);
    if (USE_LOCAL_MOCK_DATA) {
      await signOutLocalDemo();
      return;
    }
    await signOut(auth);
  };

  const actorDisplayName =
    staffAccess?.ownerAccount?.name ||
    staffAccess?.managerAccount?.name ||
    firebaseUser?.displayName ||
    (staffAccess?.isOwner ? 'Salon Owner' : 'Salon Manager');

  const resolveBranchRef = (branchId?: string): BranchRef => {
    if (branchId) {
      const found = db.branches.find((b) => b.id === branchId);
      if (found) {
        return {
          id: found.id,
          name: found.name,
          code: found.code,
          address: found.address,
          phone: found.phone,
          gstin: found.gstin,
        };
      }
    }
    if (db.branches.length > 0) {
      const preferred =
        db.branches.find((b) => b.id === DEFAULT_BRANCH_ID) || db.branches[0];
      return {
        id: preferred.id,
        name: preferred.name,
        code: preferred.code,
        address: preferred.address,
        phone: preferred.phone,
        gstin: preferred.gstin,
      };
    }
    return { id: DEFAULT_BRANCH_ID, name: DEFAULT_BRANCH_NAME, code: 'SLN' };
  };

  const handleQuickAssignPackage = async (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
  }) => {
    const managerBranch: BranchRef = {
      id: staffAccess?.branchId || DEFAULT_BRANCH_ID,
      name: staffAccess?.branchName || DEFAULT_BRANCH_NAME,
      code: staffAccess?.branchDetails?.code || 'SLN',
      address: staffAccess?.branchDetails?.address,
      phone: staffAccess?.branchDetails?.phone,
      gstin: staffAccess?.branchDetails?.gstin,
    };
    return quickAssignPackageInFirestore(db.soldPackages, {
      ...payload,
      actorName: actorDisplayName,
      branch: managerBranch,
      existingRegularInvoices: db.regularInvoices,
    });
  };

  const handleCreateRegularInvoice = async (payload: {
    customerMobileNo: string;
    customerName: string;
    serviceValue: number;
    date: string;
  }) => {
    const managerBranch: BranchRef = {
      id: staffAccess?.branchId || DEFAULT_BRANCH_ID,
      name: staffAccess?.branchName || DEFAULT_BRANCH_NAME,
      code: staffAccess?.branchDetails?.code || 'SLN',
      address: staffAccess?.branchDetails?.address,
      phone: staffAccess?.branchDetails?.phone,
      gstin: staffAccess?.branchDetails?.gstin,
    };
    return createRegularInvoiceInFirestore(db.soldPackages, db.regularInvoices, {
      ...payload,
      actorName: actorDisplayName,
      branch: managerBranch,
    });
  };

  const handleUpdatePackageService = async (
    soldPackageId: string,
    newServicesAmount: number,
    date: string
  ) => {
    const managerBranch: BranchRef = {
      id: staffAccess?.branchId || DEFAULT_BRANCH_ID,
      name: staffAccess?.branchName || DEFAULT_BRANCH_NAME,
      code: staffAccess?.branchDetails?.code || 'SLN',
      address: staffAccess?.branchDetails?.address,
      phone: staffAccess?.branchDetails?.phone,
      gstin: staffAccess?.branchDetails?.gstin,
    };
    return updateSoldPackageServiceInFirestore(
      soldPackageId,
      newServicesAmount,
      date,
      actorDisplayName,
      managerBranch
    );
  };

  const assertCanCrud = () => {
    if (!canCrud) {
      throw new Error('Only vallapuneni6 can create, edit, or delete records.');
    }
  };

  const handleCreateBranch = async (payload: {
    id?: string;
    name: string;
    code?: string;
    address?: string;
    phone?: string;
    gstin?: string;
    logoDataUrl?: string;
  }) => {
    const created = await createBranchInFirestore(payload);
    setToastMessage(`Added salon branch ${created.name}.`);
  };

  const handleUpdateBranch = async (
    branchId: string,
    payload: {
      name: string;
      code?: string;
      address?: string;
      phone?: string;
      gstin?: string;
      logoDataUrl?: string;
    }
  ) => {
    await updateBranchInFirestore(branchId, payload);
    setToastMessage(`Updated salon branch ${payload.name}.`);
  };

  const handleDeleteBranch = async (branch: SalonBranch) => {
    await deleteBranchInFirestore(branch.id);
    setToastMessage(`Deleted salon branch ${branch.name}.`);
  };

  const handleAssignLegacyRecords = async (targetBranch: BranchRef) => {
    assertCanCrud();
    const result = await assignLegacyRecordsToBranchInFirestore(
      targetBranch,
      db.soldPackages,
      db.customers,
      db.managers,
      actorDisplayName
    );
    setToastMessage(
      `Assigned ${result.updatedPackages} packages, ${result.updatedCustomers} customers, and ${result.updatedManagers} managers to ${targetBranch.name}.`
    );
  };

  const handleCreateManager = async (payload: {
    name: string;
    mobileNo: string;
    username: string;
    password: string;
    branchId: string;
    branchName: string;
  }) => {
    const created = await createManagerInFirestore(payload);
    setToastMessage(
      `Added manager ${created.name} (@${created.username} · ${payload.branchName}).`
    );
  };

  const handleUpdateManagerBranch = async (
    managerId: string,
    branch: { id: string; name: string }
  ) => {
    await updateManagerBranchInFirestore(managerId, branch);
    const mgr = db.managers.find((m) => m.id === managerId);
    setToastMessage(
      `Assigned ${mgr?.name || 'manager'} to ${branch.name}.`
    );
  };

  const handleCreateOwner = async (payload: {
    name: string;
    mobileNo: string;
    username: string;
    password: string;
  }) => {
    const created = await createOwnerInFirestore(payload);
    setToastMessage(`Added owner ${created.name} (@${created.username}).`);
  };

  const handleDeleteOwner = async (owner: OwnerAccount) => {
    await deleteOwnerInFirestore(owner.id);
    setToastMessage(`Removed owner access for ${owner.name} (@${owner.username}).`);
  };

  const handleImportPackages = async (
    items: ImportedPackageInput[],
    branchId: string
  ) => {
    const defaultBranch = resolveBranchRef(branchId);
    const { importedCount, activeCount, closedCount, skippedCount } =
      await importSoldPackagesInFirestore(
        db.customers,
        db.packages,
        db.soldPackages,
        items,
        actorDisplayName,
        db.branches,
        defaultBranch,
        canCrud
      );
    setToastMessage(
      skippedCount > 0
        ? `Imported ${importedCount} new packages (${activeCount} active, ${closedCount} closed; ${skippedCount} existing skipped in view-only mode).`
        : `Imported ${importedCount} packages (${activeCount} active, ${closedCount} closed saved).`
    );
  };

  const handleOwnerUpdatePackage = async (
    soldPackageId: string,
    input: OwnerUpdateSoldPackageInput
  ) => {
    assertCanCrud();
    await updateSoldPackageByOwnerInFirestore(
      soldPackageId,
      input,
      actorDisplayName
    );
    setToastMessage(
      `Updated package ${input.receiptNo} for ${input.customerName}.`
    );
  };

  const handleOwnerDeletePackage = async (soldPackageId: string) => {
    assertCanCrud();
    const target = db.soldPackages.find((sp) => sp.id === soldPackageId);
    await deleteSoldPackageInFirestore(soldPackageId);
    if (selectedHistoryPackage?.id === soldPackageId) {
      setSelectedHistoryPackage(null);
    }
    setToastMessage(
      target
        ? `Deleted package ${target.receiptNo} (${target.customerName}).`
        : 'Deleted package record.'
    );
  };

  const handleOwnerUpdateRegularInvoice = async (
    invoiceId: string,
    input: OwnerUpdateRegularInvoiceInput
  ) => {
    assertCanCrud();
    await updateRegularInvoiceInFirestore(invoiceId, input, actorDisplayName);
    setToastMessage(
      `Updated regular bill ${input.receiptNo} for ${input.customerName}.`
    );
  };

  const handleOwnerDeleteRegularInvoice = async (invoiceId: string) => {
    assertCanCrud();
    const target = db.regularInvoices.find((ri) => ri.id === invoiceId);
    await deleteRegularInvoiceInFirestore(invoiceId);
    setToastMessage(
      target
        ? `Deleted regular bill ${target.receiptNo} (${target.customerName}).`
        : 'Deleted regular bill.'
    );
  };

  if (!authReady || (firebaseUser && isResolvingAccess)) {
    return (
      <div className="min-h-screen bg-[#f5f7fa] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <Loader2 className="w-7 h-7 text-naturals-700 animate-spin" aria-hidden="true" />
          <p className="text-sm font-medium">Connecting to Salon Package Manager…</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !staffAccess?.isAuthorized) {
    return (
      <LoginScreen
        preferredRole={preferredRole}
        onSelectPreferredRole={setPreferredRole}
        unauthorizedUser={
          firebaseUser && staffAccess && !staffAccess.isAuthorized ? firebaseUser : null
        }
        authError={authError}
      />
    );
  }

  const resolvedSessionUsername =
    staffAccess.ownerAccount?.username ||
    staffAccess.managerAccount?.username ||
    firebaseUser.username ||
    emailToUsername(firebaseUser.email ?? '');

  const session: ManagerSession = {
    uid: firebaseUser.uid,
    username: resolvedSessionUsername,
    email: firebaseUser.email ?? '',
    name: actorDisplayName,
    branchId: staffAccess.branchId || DEFAULT_BRANCH_ID,
    branch: staffAccess.isOwner
      ? `All Branches (${db.branches.length})`
      : staffAccess.branchName || DEFAULT_BRANCH_NAME,
    branchCode: staffAccess.branchDetails?.code,
    branchAddress: staffAccess.branchDetails?.address,
    branchPhone: staffAccess.branchDetails?.phone,
    branchGstin: staffAccess.branchDetails?.gstin,
    branchLogoDataUrl: staffAccess.branchDetails?.logoDataUrl,
    role: staffAccess.isOwner ? 'owner' : 'manager',
    isOwnerAccount: staffAccess.isOwner,
    canCrud,
    loggedInAt: new Date().toISOString(),
  };

  if (session.role === 'manager') {
    return (
      <ManagerPortal
        session={session}
        db={db}
        onLogout={handleLogout}
        onUpdatePackageService={handleUpdatePackageService}
        onQuickAssignPackage={handleQuickAssignPackage}
        onCreateRegularInvoice={handleCreateRegularInvoice}
      />
    );
  }

  const navItems: {
    id: OwnerSidebarTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'regular-bills', label: 'Regular Bills', icon: ReceiptText },
    { id: 'customer-performance', label: 'Customer Performance', icon: BarChart3 },
    { id: 'branches', label: 'Branches', icon: Building2 },
    { id: 'managers', label: 'Managers', icon: UserCog },
    ...(isSuperOwner
      ? [{ id: 'owners' as OwnerSidebarTab, label: 'Owners', icon: ShieldCheck }]
      : []),
  ];

  const sidebarContent = (
    <div className="h-full flex flex-col justify-between bg-naturals-950 text-naturals-100">
      <div>
        {/* Brand */}
        <div className="px-5 h-16 flex items-center justify-between border-b border-naturals-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-naturals-700 text-white shrink-0">
              <Scissors className="w-4 h-4" aria-hidden="true" />
            </span>
            <span className="font-display text-sm font-semibold text-white tracking-tight leading-tight">
              Salon Package Manager
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 text-naturals-300 hover:text-white rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs: Dashboard & Managers */}
        <nav aria-label="Primary sidebar navigation" className="p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setIsMobileSidebarOpen(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-naturals-700 text-white'
                    : 'text-naturals-200 hover:text-white hover:bg-naturals-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Owner Footer */}
      <div className="p-4 border-t border-naturals-900 space-y-3">
        <div className="px-2">
          <p className="text-sm font-medium text-white truncate">{session.name}</p>
          <p className="text-xs font-mono text-naturals-300 truncate mt-0.5">@{session.username}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-naturals-200 hover:text-white hover:bg-naturals-900 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f5f7fa] flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-naturals-900 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setIsMobileSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-64 max-w-[80vw] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 whitespace-nowrap">Owner Dashboard</span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {activeTab === 'dashboard'
                  ? 'Dashboard'
                  : activeTab === 'regular-bills'
                  ? 'Regular Bills'
                  : activeTab === 'customer-performance'
                  ? 'Customer Performance'
                  : activeTab === 'branches'
                  ? 'Branches'
                  : activeTab === 'managers'
                  ? 'Managers'
                  : 'Owners'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500 whitespace-nowrap">
              {session.branch}
            </span>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1400px] w-full mx-auto">
          {toastMessage && (
            <div
              role="status"
              className="mb-5 px-4 py-3 bg-naturals-50 border border-naturals-200 rounded-lg flex items-center justify-between gap-3 text-sm text-naturals-900"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-naturals-700 shrink-0" aria-hidden="true" />
                <span className="truncate">{toastMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                aria-label="Dismiss notification"
                className="p-1 text-naturals-700 hover:text-naturals-900 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activeTab === 'owners' && isSuperOwner ? (
            <OwnersView
              owners={db.owners}
              managers={db.managers}
              currentUsername={session.username}
              onCreateOwner={handleCreateOwner}
              onDeleteOwner={handleDeleteOwner}
            />
          ) : activeTab === 'regular-bills' ? (
            <OwnerRegularBillsView
              regularInvoices={db.regularInvoices}
              customers={db.customers}
              branches={db.branches}
              managers={db.managers}
              owners={db.owners}
              canCrud={canCrud}
              onUpdateRegularInvoice={handleOwnerUpdateRegularInvoice}
              onDeleteRegularInvoice={handleOwnerDeleteRegularInvoice}
            />
          ) : activeTab === 'customer-performance' ? (
            <CustomerPerformanceView
              soldPackages={db.soldPackages}
              regularInvoices={db.regularInvoices}
              branches={db.branches}
              managers={db.managers}
              owners={db.owners}
              servicesCacheRef={packageServicesCacheRef}
            />
          ) : activeTab === 'branches' ? (
            <BranchesView
              branches={db.branches}
              managers={db.managers}
              soldPackages={db.soldPackages}
              customers={db.customers}
              canCrud={isOwnerUser}
              canAssignLegacy={canCrud}
              onCreateBranch={handleCreateBranch}
              onUpdateBranch={handleUpdateBranch}
              onDeleteBranch={handleDeleteBranch}
              onAssignLegacyRecords={handleAssignLegacyRecords}
            />
          ) : activeTab === 'managers' ? (
            <ManagersView
              managers={db.managers}
              owners={db.owners}
              branches={db.branches}
              canCrud={isOwnerUser}
              onCreateManager={handleCreateManager}
              onUpdateManagerBranch={handleUpdateManagerBranch}
            />
          ) : (
            <OwnerDashboardView
              soldPackages={db.soldPackages}
              regularInvoices={db.regularInvoices}
              managers={db.managers}
              owners={db.owners}
              branches={db.branches}
              canCrud={canCrud}
              onOpenHistory={(sold) => setSelectedHistoryPackage(sold)}
              onImportPackages={handleImportPackages}
              onUpdatePackage={handleOwnerUpdatePackage}
              onDeletePackage={handleOwnerDeletePackage}
            />
          )}
        </main>
      </div>

      {/* Customer Service History Modal */}
      <ServiceHistoryModal
        soldPackage={selectedHistoryPackage}
        managers={db.managers}
        owners={db.owners}
        branches={db.branches}
        onClose={() => setSelectedHistoryPackage(null)}
      />
    </div>
  );
}
