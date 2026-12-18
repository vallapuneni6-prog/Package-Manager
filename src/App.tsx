import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Scissors,
  ShieldCheck,
  UserCog,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { LoginScreen } from './components/LoginScreen';
import { ManagerPortal } from './components/ManagerPortal';
import { ManagersView } from './components/ManagersView';
import { OwnerDashboardView } from './components/OwnerDashboardView';
import { OwnersView } from './components/OwnersView';
import { ServiceHistoryModal } from './components/ServiceHistoryModal';
import { auth } from './firebase';
import {
  createManagerInFirestore,
  createOwnerInFirestore,
  deleteOwnerInFirestore,
  deleteSoldPackageInFirestore,
  importSoldPackagesInFirestore,
  OwnerUpdateSoldPackageInput,
  quickAssignPackageInFirestore,
  resetDatabaseInFirestore,
  resolveStaffAccess,
  StaffAccessResolution,
  subscribeCustomers,
  subscribeManagers,
  subscribeOwners,
  subscribePackages,
  subscribeSoldPackages,
  updateSoldPackageByOwnerInFirestore,
  updateSoldPackageServiceInFirestore,
} from './data/firestoreSalonStore';
import { ImportedPackageInput } from './data/salonStore';
import {
  ManagerSession,
  OwnerAccount,
  OwnerSidebarTab,
  SalonDatabaseState,
  SoldPackage,
  UserRole,
} from './types/salon';

const EMPTY_DB: SalonDatabaseState = {
  packages: [],
  customers: [],
  managers: [],
  owners: [],
  soldPackages: [],
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [staffAccess, setStaffAccess] = useState<StaffAccessResolution | null>(null);
  const [isResolvingAccess, setIsResolvingAccess] = useState(false);
  const [authError, setAuthError] = useState('');

  const [preferredRole, setPreferredRole] = useState<UserRole>('manager');
  const [activeRole, setActiveRole] = useState<UserRole>('owner');

  const [db, setDb] = useState<SalonDatabaseState>(EMPTY_DB);
  const [activeTab, setActiveTab] = useState<OwnerSidebarTab>('dashboard');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const [selectedHistoryPackage, setSelectedHistoryPackage] =
    useState<SoldPackage | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<Error | null>(null);

  if (syncError) {
    throw syncError;
  }

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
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
        if (access.isAuthorized) {
          if (access.isOwner) {
            setActiveRole(preferredRole);
          } else {
            setActiveRole('manager');
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setAuthError(
          err instanceof Error ? err.message : 'Unable to verify account permissions.'
        );
        setStaffAccess({
          isAuthorized: false,
          isOwner: false,
          isManager: false,
          ownerAccount: null,
          managerAccount: null,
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
  }, [authReady, firebaseUser, preferredRole]);

  // Auth-gated live Firestore subscriptions
  const isAuthorized = Boolean(authReady && firebaseUser && staffAccess?.isAuthorized);
  const isOwnerUser = Boolean(staffAccess?.isOwner);

  useEffect(() => {
    if (!isAuthorized) return;

    const unsubSold = subscribeSoldPackages(
      (soldPackages) => {
        setDb((prev) => ({ ...prev, soldPackages }));
      },
      setSyncError
    );
    const unsubCust = subscribeCustomers(
      (customers) => {
        setDb((prev) => ({ ...prev, customers }));
      },
      setSyncError
    );
    const unsubPkg = subscribePackages(
      (packages) => {
        setDb((prev) => ({ ...prev, packages }));
      },
      setSyncError
    );
    const unsubMgr = isOwnerUser
      ? subscribeManagers(
          (managers) => {
            setDb((prev) => ({ ...prev, managers }));
          },
          setSyncError
        )
      : () => {};
    const unsubOwn = isOwnerUser
      ? subscribeOwners(
          (owners) => {
            setDb((prev) => ({ ...prev, owners }));
          },
          setSyncError
        )
      : () => {};

    return () => {
      unsubSold();
      unsubCust();
      unsubPkg();
      unsubMgr();
      unsubOwn();
    };
  }, [isAuthorized, isOwnerUser]);

  const handleLogout = async () => {
    setIsMobileSidebarOpen(false);
    setSelectedHistoryPackage(null);
    await signOut(auth);
  };

  const handleResetDemo = async () => {
    if (!isOwnerUser) return;
    await resetDatabaseInFirestore();
    setSelectedHistoryPackage(null);
    setToastMessage('All package and customer data has been cleared from Firestore.');
  };

  const actorDisplayName =
    staffAccess?.ownerAccount?.name ||
    staffAccess?.managerAccount?.name ||
    firebaseUser?.displayName ||
    (staffAccess?.isOwner ? 'Salon Owner' : 'Salon Manager');

  const handleQuickAssignPackage = async (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
  }) => {
    return quickAssignPackageInFirestore(db.soldPackages, {
      ...payload,
      actorName: actorDisplayName,
    });
  };

  const handleUpdatePackageService = async (
    soldPackageId: string,
    newServicesAmount: number,
    date: string
  ) => {
    return updateSoldPackageServiceInFirestore(
      soldPackageId,
      newServicesAmount,
      date,
      actorDisplayName
    );
  };

  const handleCreateManager = async (payload: {
    name: string;
    mobileNo: string;
    email: string;
    password: string;
  }) => {
    const created = await createManagerInFirestore(payload);
    setToastMessage(`Added manager ${created.name} (${created.email}).`);
  };

  const handleCreateOwner = async (payload: {
    name: string;
    mobileNo: string;
    email: string;
    password: string;
  }) => {
    const created = await createOwnerInFirestore(payload);
    setToastMessage(`Added owner ${created.name} (${created.email}).`);
  };

  const handleDeleteOwner = async (owner: OwnerAccount) => {
    await deleteOwnerInFirestore(owner.id);
    setToastMessage(`Removed owner access for ${owner.name} (${owner.email}).`);
  };

  const handleImportPackages = async (items: ImportedPackageInput[]) => {
    const { importedCount, activeCount, closedCount } =
      await importSoldPackagesInFirestore(
        db.customers,
        db.packages,
        db.soldPackages,
        items,
        actorDisplayName
      );
    setToastMessage(
      `Imported ${importedCount} packages (${activeCount} active, ${closedCount} closed saved).`
    );
  };

  const handleOwnerCreatePackage = async (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
  }) => {
    const { receiptNo } = await quickAssignPackageInFirestore(
      db.soldPackages,
      {
        ...payload,
        actorName: actorDisplayName,
      }
    );
    setToastMessage(
      `Added package ${receiptNo} for ${payload.customerName}.`
    );
  };

  const handleOwnerUpdatePackage = async (
    soldPackageId: string,
    input: OwnerUpdateSoldPackageInput
  ) => {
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

  if (!authReady || (firebaseUser && isResolvingAccess)) {
    return (
      <div className="min-h-screen bg-[#faf8fc] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <Loader2 className="w-7 h-7 text-naturals-700 animate-spin" aria-hidden="true" />
          <p className="text-sm font-medium">Connecting to Naturals Package Manager…</p>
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

  const session: ManagerSession = {
    uid: firebaseUser.uid,
    email: firebaseUser.email ?? '',
    name: actorDisplayName,
    branch: 'Naturals · Madinaguda',
    role: staffAccess.isOwner ? activeRole : 'manager',
    isOwnerAccount: staffAccess.isOwner,
    loggedInAt: new Date().toISOString(),
  };

  if (session.role === 'manager') {
    return (
      <ManagerPortal
        session={session}
        db={db}
        onLogout={handleLogout}
        onResetDemo={handleResetDemo}
        onSwitchToOwner={
          session.isOwnerAccount ? () => setActiveRole('owner') : undefined
        }
        onUpdatePackageService={handleUpdatePackageService}
        onQuickAssignPackage={handleQuickAssignPackage}
      />
    );
  }

  const navItems: {
    id: OwnerSidebarTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'managers', label: 'Managers', icon: UserCog },
    { id: 'owners', label: 'Owners', icon: ShieldCheck },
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
            <span className="font-display text-base font-semibold text-white tracking-tight truncate">
              Naturals Owner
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
          <p className="text-xs text-naturals-300 truncate mt-0.5">{session.email}</p>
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
    <div className="min-h-screen bg-[#faf8fc] flex">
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

          {activeTab === 'dashboard' ? (
            <OwnerDashboardView
              soldPackages={db.soldPackages}
              customers={db.customers}
              managers={db.managers}
              owners={db.owners}
              onOpenHistory={(sold) => setSelectedHistoryPackage(sold)}
              onImportPackages={handleImportPackages}
              onCreatePackage={handleOwnerCreatePackage}
              onUpdatePackage={handleOwnerUpdatePackage}
              onDeletePackage={handleOwnerDeletePackage}
            />
          ) : activeTab === 'managers' ? (
            <ManagersView
              managers={db.managers}
              owners={db.owners}
              onCreateManager={handleCreateManager}
            />
          ) : (
            <OwnersView
              owners={db.owners}
              managers={db.managers}
              currentUserEmail={session.email}
              onCreateOwner={handleCreateOwner}
              onDeleteOwner={handleDeleteOwner}
            />
          )}
        </main>
      </div>

      {/* Customer Service History Modal */}
      <ServiceHistoryModal
        soldPackage={selectedHistoryPackage}
        managers={db.managers}
        owners={db.owners}
        onClose={() => setSelectedHistoryPackage(null)}
      />
    </div>
  );
}
