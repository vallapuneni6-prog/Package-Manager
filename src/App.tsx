import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  CheckCircle2,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  ReceiptText,
  ShieldCheck,
  UserCog,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { BranchesView } from './components/BranchesView';
import {
  CachedPackageServicesEntry,
  CustomerPerformanceView,
  getPackageServiceSignature,
} from './components/CustomerPerformanceView';
import { LoginScreen } from './components/LoginScreen';
import { ManagerPortal } from './components/ManagerPortal';
import { ManagersView } from './components/ManagersView';
import { OwnerDashboardView } from './components/OwnerDashboardView';
import { OwnerEditPackageModal } from './components/OwnerEditPackageModal';
import { OwnerInvoiceHistoryView } from './components/OwnerInvoiceHistoryView';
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
  applyInvoiceRenumberPlanInFirestore,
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
  fetchSoldPackageServices,
  importSoldPackagesInFirestore,
  OwnerUpdateRegularInvoiceInput,
  OwnerUpdateSoldPackageInput,
  quickAssignPackageInFirestore,
  resolveStaffAccess,
  StaffAccessResolution,
  subscribeBranchById,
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
  formatCurrency,
  formatDateShort,
  getSoldPackageServicesUsed,
  getTodayDateInputValue,
  ImportedPackageInput,
  InvoiceRenumberPlanItem,
  isInitialPackageService,
  parseDateToYmd,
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

  const [selectedHistoryPackage, setSelectedHistoryPackage] =
    useState<SoldPackage | null>(null);
  const [historyEditTarget, setHistoryEditTarget] = useState<{
    pkg: SoldPackage;
    focusServiceId: string | null;
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<Error | null>(null);
  const [isOwnerMobileSummaryOpen, setIsOwnerMobileSummaryOpen] = useState(false);
  const [ownerBranchFilter, setOwnerBranchFilter] = useState<string>('all');
  const [ownerSelectedMonth, setOwnerSelectedMonth] = useState<string>('all');
  const [ownerSelectedYear, setOwnerSelectedYear] = useState<string>('all');
  const [ownerSelectedDate, setOwnerSelectedDate] = useState<string>('');
  const [ownerMobilePeriodFilter, setOwnerMobilePeriodFilter] = useState<'today' | 'month'>(
    'today'
  );
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : false
  );
  const [liveManagerBranch, setLiveManagerBranch] = useState<SalonBranch | null>(null);
  const packageServicesCacheRef = useRef<Map<string, CachedPackageServicesEntry>>(
    new Map()
  );
  const inFlightServiceSigsRef = useRef<Map<string, string>>(new Map());
  const isMountedRef = useRef(true);
  const [servicesCacheVersion, setServicesCacheVersion] = useState(0);
  const [hydratingServicesCount, setHydratingServicesCount] = useState(0);
  const [todayYmd, setTodayYmd] = useState<string>(() => getTodayDateInputValue());

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const syncToday = () => {
      const next = getTodayDateInputValue();
      setTodayYmd((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('focus', syncToday);
    return () => window.removeEventListener('focus', syncToday);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    packageServicesCacheRef.current.clear();
    inFlightServiceSigsRef.current.clear();
    setServicesCacheVersion((v) => v + 1);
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
          setLiveManagerBranch(null);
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
        setLiveManagerBranch(null);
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

    const unsubManagerBranch = managerBranchScope
      ? subscribeBranchById(
          managerBranchScope,
          (branch) => {
            setLiveManagerBranch(branch);
          },
          () => {
            // Keep login-resolved branch fallback if live branch doc is temporarily unavailable
          }
        )
      : () => {
          setLiveManagerBranch(null);
        };

    return () => {
      unsubSold();
      unsubRegular();
      unsubCust();
      unsubPkg();
      unsubBranches();
      unsubMgr();
      unsubOwn();
      unsubManagerBranch();
    };
  }, [isAuthorized, isOwnerUser, isSuperOwner, managerBranchScope]);

  // Hydrate service subcollections for current month/today (and selected month/year)
  // into the shared cache so Owner footer "USED" matches Manager Dashboard without extra reads
  useEffect(() => {
    if (!isAuthorized || !isOwnerUser || db.soldPackages.length === 0) return;

    const currentMonthPrefix = todayYmd.slice(0, 7);
    const hasCustomPeriod =
      ownerSelectedMonth !== 'all' || ownerSelectedYear !== 'all';

    const matchesHydrationWindow = (ymd: string | null): boolean => {
      if (!ymd) return false;
      if (ownerSelectedDate && ymd === ownerSelectedDate) return true;
      if (ymd.startsWith(currentMonthPrefix)) return true;
      if (!hasCustomPeriod) return false;
      if (
        ownerSelectedYear !== 'all' &&
        Number(ymd.slice(0, 4)) !== Number(ownerSelectedYear)
      ) {
        return false;
      }
      if (
        ownerSelectedMonth !== 'all' &&
        Number(ymd.slice(5, 7)) !== Number(ownerSelectedMonth)
      ) {
        return false;
      }
      return true;
    };

    const currentMonthStart = `${currentMonthPrefix}-01`;
    const currentMonthEnd = `${currentMonthPrefix}-31`;

    const spansRange = (
      lo: string,
      hi: string,
      rangeStart: string,
      rangeEnd: string
    ): boolean => lo <= rangeEnd && hi >= rangeStart;

    const spansHydrationWindow = (
      assignedYmd: string | null,
      updatedYmd: string | null
    ): boolean => {
      if (!assignedYmd || !updatedYmd) return false;
      const lo = assignedYmd <= updatedYmd ? assignedYmd : updatedYmd;
      const hi = assignedYmd <= updatedYmd ? updatedYmd : assignedYmd;

      if (ownerSelectedDate && spansRange(lo, hi, ownerSelectedDate, ownerSelectedDate)) {
        return true;
      }
      if (spansRange(lo, hi, currentMonthStart, currentMonthEnd)) {
        return true;
      }
      if (!hasCustomPeriod) return false;

      if (ownerSelectedYear !== 'all' && ownerSelectedMonth !== 'all') {
        const mm = String(Number(ownerSelectedMonth)).padStart(2, '0');
        return spansRange(
          lo,
          hi,
          `${ownerSelectedYear}-${mm}-01`,
          `${ownerSelectedYear}-${mm}-31`
        );
      }
      if (ownerSelectedYear !== 'all') {
        return spansRange(
          lo,
          hi,
          `${ownerSelectedYear}-01-01`,
          `${ownerSelectedYear}-12-31`
        );
      }
      if (ownerSelectedMonth !== 'all') {
        const mm = String(Number(ownerSelectedMonth)).padStart(2, '0');
        const loYear = Number(lo.slice(0, 4));
        const hiYear = Number(hi.slice(0, 4));
        for (let y = loYear; y <= hiYear; y += 1) {
          if (spansRange(lo, hi, `${y}-${mm}-01`, `${y}-${mm}-31`)) {
            return true;
          }
        }
      }
      return false;
    };

    const toFetch = db.soldPackages.filter((pkg) => {
      if (pkg.servicesCount <= 0 && pkg.servicesUsedTotal <= 0) return false;
      const assignedYmd = parseDateToYmd(pkg.assignedAt);
      const updatedYmd = pkg.updatedAt ? parseDateToYmd(pkg.updatedAt) : null;
      const inWindow =
        matchesHydrationWindow(assignedYmd) ||
        matchesHydrationWindow(updatedYmd) ||
        (pkg.servicesCount > 1 && spansHydrationWindow(assignedYmd, updatedYmd));
      if (!inWindow) {
        return false;
      }
      const sig = getPackageServiceSignature(pkg);
      const cached = packageServicesCacheRef.current.get(pkg.id);
      if (cached && cached.sig === sig) return false;
      if (pkg.services.length > 0 && pkg.services.length >= pkg.servicesCount) {
        packageServicesCacheRef.current.set(pkg.id, { sig, services: pkg.services });
        return false;
      }
      if (inFlightServiceSigsRef.current.get(pkg.id) === sig) return false;
      return true;
    });

    if (toFetch.length === 0) return;

    setHydratingServicesCount((c) => c + toFetch.length);

    toFetch.forEach((pkg) => {
      const sig = getPackageServiceSignature(pkg);
      inFlightServiceSigsRef.current.set(pkg.id, sig);
      fetchSoldPackageServices(pkg.id)
        .then((items) => {
          if (inFlightServiceSigsRef.current.get(pkg.id) === sig) {
            inFlightServiceSigsRef.current.delete(pkg.id);
          }
          if (items.length > 0 || pkg.servicesCount === 0) {
            packageServicesCacheRef.current.set(pkg.id, { sig, services: items });
          }
          if (isMountedRef.current) {
            setServicesCacheVersion((v) => v + 1);
          }
        })
        .catch((err) => {
          if (inFlightServiceSigsRef.current.get(pkg.id) === sig) {
            inFlightServiceSigsRef.current.delete(pkg.id);
          }
          console.error('Failed to load service items for package:', pkg.id, err);
        })
        .finally(() => {
          if (isMountedRef.current) {
            setHydratingServicesCount((c) => Math.max(0, c - 1));
          }
        });
    });
  }, [
    isAuthorized,
    isOwnerUser,
    db.soldPackages,
    todayYmd,
    ownerSelectedDate,
    ownerSelectedMonth,
    ownerSelectedYear,
  ]);

  const ownerActiveBranchLabel = useMemo(() => {
    if (ownerBranchFilter === 'all') return 'All Branches';
    if (ownerBranchFilter === '__unassigned__') return 'Unassigned (Legacy)';
    return db.branches.find((b) => b.id === ownerBranchFilter)?.name || ownerBranchFilter;
  }, [ownerBranchFilter, db.branches]);

  const ownerFooterStats = useMemo(() => {
    void servicesCacheVersion;
    const defaultYear = Number(todayYmd.slice(0, 4));
    const defaultMonth = Number(todayYmd.slice(5, 7));
    const isUsingDefaultCurrentMonth =
      ownerSelectedMonth === 'all' && ownerSelectedYear === 'all';
    const now = new Date();
    const defaultMonthLabel = now.toLocaleDateString('en-IN', {
      month: 'long',
      year: 'numeric',
    });

    const matchesBranch = (branchId?: string): boolean => {
      if (ownerBranchFilter === 'all') return true;
      if (ownerBranchFilter === '__unassigned__') return !branchId;
      return branchId === ownerBranchFilter;
    };

    const matchesSelectedPeriod = (ymd: string | null): boolean => {
      if (ownerSelectedMonth === 'all' && ownerSelectedYear === 'all') return true;
      if (!ymd) return false;
      if (ownerSelectedYear !== 'all' && Number(ymd.slice(0, 4)) !== Number(ownerSelectedYear)) {
        return false;
      }
      if (ownerSelectedMonth !== 'all' && Number(ymd.slice(5, 7)) !== Number(ownerSelectedMonth)) {
        return false;
      }
      return true;
    };

    const matchesRevenuePeriod = (ymd: string | null): boolean => {
      if (!ymd) return false;
      if (isUsingDefaultCurrentMonth) {
        return (
          Number(ymd.slice(0, 4)) === defaultYear &&
          Number(ymd.slice(5, 7)) === defaultMonth
        );
      }
      return matchesSelectedPeriod(ymd);
    };

    let totalPackagesValue = 0;
    let totalSoldCount = 0;
    let activePackagesCount = 0;
    let closedPackagesCount = 0;
    let monthPackageRevenue = 0;
    let monthPackagesCount = 0;
    let monthServicesUsedValue = 0;
    let monthServiceEntriesCount = 0;
    let todayPackageRevenue = 0;
    let todayPackagesCount = 0;
    let todayServicesUsedValue = 0;
    let todayServiceEntriesCount = 0;

    for (const item of db.soldPackages) {
      if (!matchesBranch(item.branchId)) continue;
      const assignedYmd = parseDateToYmd(item.assignedAt);

      if (matchesSelectedPeriod(assignedYmd)) {
        totalPackagesValue += item.packageValue;
        totalSoldCount += 1;
        const used = getSoldPackageServicesUsed(item);
        const balance = item.serviceValue - used;
        if (item.serviceValue > 0 && balance > 0) {
          activePackagesCount += 1;
        } else {
          closedPackagesCount += 1;
        }
      }

      const assignedInMonth = matchesRevenuePeriod(assignedYmd);
      const assignedToday = assignedYmd === todayYmd;
      if (assignedInMonth) {
        monthPackageRevenue += item.packageValue;
        monthPackagesCount += 1;
      }
      if (assignedToday) {
        todayPackageRevenue += item.packageValue;
        todayPackagesCount += 1;
      }

      const cached = packageServicesCacheRef.current.get(item.id)?.services;
      const srvItems =
        item.services.length > 0 ? item.services : cached ?? [];

      if (srvItems.length > 0) {
        for (const srv of srvItems) {
          const srvDate = parseDateToYmd(srv.date || srv.createdAt || item.assignedAt);
          const amount = Number(srv.priceInclGst) || 0;
          if (amount <= 0) continue;
          const isExistingRedemption = !isInitialPackageService(srv);
          if (matchesRevenuePeriod(srvDate)) {
            monthServicesUsedValue += amount;
            if (isExistingRedemption) {
              monthServiceEntriesCount += 1;
            }
          }
          if (srvDate === todayYmd) {
            todayServicesUsedValue += amount;
            if (isExistingRedemption) {
              todayServiceEntriesCount += 1;
            }
          }
        }
      } else if (Number(item.servicesUsedTotal) > 0) {
        // Fallback before subcollection loads: include value, skip invoice count
        // because initial services on newly assigned packages are already in PKG count.
        const fallbackAmount = Number(item.servicesUsedTotal) || 0;
        if (assignedInMonth) {
          monthServicesUsedValue += fallbackAmount;
        }
        if (assignedToday) {
          todayServicesUsedValue += fallbackAmount;
        }
      }
    }

    let monthRegularRevenue = 0;
    let monthRegularCount = 0;
    let todayRegularRevenue = 0;
    let todayRegularCount = 0;

    for (const inv of db.regularInvoices) {
      if (!matchesBranch(inv.branchId)) continue;
      const amt = Number.isFinite(inv.serviceValue) ? inv.serviceValue : 0;
      const invYmd = parseDateToYmd(inv.date || inv.createdAt);
      if (matchesRevenuePeriod(invYmd)) {
        monthRegularRevenue += amt;
        monthRegularCount += 1;
      }
      if (invYmd === todayYmd) {
        todayRegularRevenue += amt;
        todayRegularCount += 1;
      }
    }

    const monthName =
      ownerSelectedMonth !== 'all'
        ? new Date(2000, Number(ownerSelectedMonth) - 1, 1).toLocaleDateString('en-IN', {
            month: 'long',
          })
        : '';
    const periodLabel = isUsingDefaultCurrentMonth
      ? defaultMonthLabel
      : monthName && ownerSelectedYear !== 'all'
      ? `${monthName} ${ownerSelectedYear}`
      : monthName || ownerSelectedYear;

    return {
      todayLabel: formatDateShort(`${todayYmd}T12:00:00`),
      monthLabel: periodLabel,
      totalPackagesValue,
      totalSoldCount,
      activePackagesCount,
      closedPackagesCount,
      monthPackageRevenue,
      monthPackagesCount,
      monthServicesUsedValue,
      monthServiceEntriesCount,
      monthRegularRevenue,
      monthRegularCount,
      monthTotalRevenue: monthPackageRevenue + monthRegularRevenue,
      monthTotalInvoices:
        monthPackagesCount + monthServiceEntriesCount + monthRegularCount,
      todayPackageRevenue,
      todayPackagesCount,
      todayServicesUsedValue,
      todayServiceEntriesCount,
      todayRegularRevenue,
      todayRegularCount,
      todayTotalRevenue: todayPackageRevenue + todayRegularRevenue,
      todayTotalInvoices:
        todayPackagesCount + todayServiceEntriesCount + todayRegularCount,
    };
  }, [
    db.soldPackages,
    db.regularInvoices,
    ownerBranchFilter,
    ownerSelectedMonth,
    ownerSelectedYear,
    todayYmd,
    servicesCacheVersion,
  ]);

  const ownerMobilePeriodStats = useMemo(() => {
    void servicesCacheVersion;
    const currentMonthPrefix = todayYmd.slice(0, 7);
    const [yr, mo] = currentMonthPrefix.split('-').map(Number);
    const currentMonthLabel =
      yr && mo
        ? new Date(yr, mo - 1, 1).toLocaleDateString('en-IN', {
            month: 'long',
            year: 'numeric',
          })
        : 'Current Month';

    const matchesBranch = (branchId?: string): boolean => {
      if (ownerBranchFilter === 'all') return true;
      if (ownerBranchFilter === '__unassigned__') return !branchId;
      return branchId === ownerBranchFilter;
    };

    const matchesPeriod = (ymd: string | null): boolean => {
      if (!ymd) return false;
      if (ownerSelectedDate) return ymd === ownerSelectedDate;
      return ownerMobilePeriodFilter === 'today'
        ? ymd === todayYmd
        : ymd.startsWith(currentMonthPrefix);
    };

    let packagesValue = 0;
    let totalSoldCount = 0;
    let activePackagesCount = 0;
    let closedPackagesCount = 0;
    let servicesUsedValue = 0;
    let serviceEntriesCount = 0;

    for (const item of db.soldPackages) {
      if (!matchesBranch(item.branchId)) continue;
      const assignedInPeriod = matchesPeriod(parseDateToYmd(item.assignedAt));
      if (assignedInPeriod) {
        packagesValue += Number(item.packageValue) || 0;
        totalSoldCount += 1;
        const used = getSoldPackageServicesUsed(item);
        const balance = item.serviceValue - used;
        if (item.serviceValue > 0 && balance > 0) {
          activePackagesCount += 1;
        } else {
          closedPackagesCount += 1;
        }
      }

      const cached = packageServicesCacheRef.current.get(item.id)?.services;
      const srvItems =
        item.services.length > 0 ? item.services : cached ?? [];

      if (srvItems.length > 0) {
        for (const srv of srvItems) {
          const srvDate = parseDateToYmd(srv.date || srv.createdAt || item.assignedAt);
          if (matchesPeriod(srvDate)) {
            const amount = Number(srv.priceInclGst) || 0;
            if (amount > 0) {
              servicesUsedValue += amount;
              if (!isInitialPackageService(srv)) {
                serviceEntriesCount += 1;
              }
            }
          }
        }
      } else if (assignedInPeriod && Number(item.servicesUsedTotal) > 0) {
        // Fallback before subcollection loads: include value, skip invoice count
        // because initial services on newly assigned packages are already in PKG count.
        servicesUsedValue += Number(item.servicesUsedTotal) || 0;
      }
    }

    let regularTotal = 0;
    let regularCount = 0;
    for (const inv of db.regularInvoices) {
      if (!matchesBranch(inv.branchId)) continue;
      if (!matchesPeriod(parseDateToYmd(inv.date || inv.createdAt))) continue;
      regularTotal += Number.isFinite(inv.serviceValue) ? inv.serviceValue : 0;
      regularCount += 1;
    }

    const selectedDateLabel = ownerSelectedDate
      ? formatDateShort(`${ownerSelectedDate}T12:00:00`)
      : '';

    return {
      periodLabel: ownerSelectedDate
        ? `Date: ${selectedDateLabel}`
        : ownerMobilePeriodFilter === 'today'
        ? `Today (${formatDateShort(`${todayYmd}T12:00:00`)})`
        : currentMonthLabel,
      shortPeriodTitle: ownerSelectedDate
        ? `${selectedDateLabel} Summary`
        : ownerMobilePeriodFilter === 'today'
        ? "Today's Summary"
        : `${currentMonthLabel} Summary`,
      packagesValue,
      servicesUsedValue,
      serviceEntriesCount,
      totalSoldCount,
      activePackagesCount,
      closedPackagesCount,
      regularTotal,
      regularCount,
      totalRevenue: packagesValue + regularTotal,
      totalInvoiceCount: totalSoldCount + serviceEntriesCount + regularCount,
    };
  }, [
    db.soldPackages,
    db.regularInvoices,
    ownerBranchFilter,
    ownerSelectedDate,
    ownerMobilePeriodFilter,
    todayYmd,
    servicesCacheVersion,
  ]);

  const handleLogout = async () => {
    setSelectedHistoryPackage(null);
    setOwnerBranchFilter('all');
    setOwnerSelectedMonth('all');
    setOwnerSelectedYear('all');
    setOwnerSelectedDate('');
    setOwnerMobilePeriodFilter('today');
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

  const activeManagerBranchDetails = liveManagerBranch ?? staffAccess?.branchDetails ?? null;

  const handleQuickAssignPackage = async (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
  }) => {
    const managerBranch: BranchRef = {
      id: activeManagerBranchDetails?.id || staffAccess?.branchId || DEFAULT_BRANCH_ID,
      name: activeManagerBranchDetails?.name || staffAccess?.branchName || DEFAULT_BRANCH_NAME,
      code: activeManagerBranchDetails?.code || '',
      address: activeManagerBranchDetails?.address,
      phone: activeManagerBranchDetails?.phone,
      gstin: activeManagerBranchDetails?.gstin,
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
      id: activeManagerBranchDetails?.id || staffAccess?.branchId || DEFAULT_BRANCH_ID,
      name: activeManagerBranchDetails?.name || staffAccess?.branchName || DEFAULT_BRANCH_NAME,
      code: activeManagerBranchDetails?.code || '',
      address: activeManagerBranchDetails?.address,
      phone: activeManagerBranchDetails?.phone,
      gstin: activeManagerBranchDetails?.gstin,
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
      id: activeManagerBranchDetails?.id || staffAccess?.branchId || DEFAULT_BRANCH_ID,
      name: activeManagerBranchDetails?.name || staffAccess?.branchName || DEFAULT_BRANCH_NAME,
      code: activeManagerBranchDetails?.code || '',
      address: activeManagerBranchDetails?.address,
      phone: activeManagerBranchDetails?.phone,
      gstin: activeManagerBranchDetails?.gstin,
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

  const handleFixInvoiceNumbers = async (items: InvoiceRenumberPlanItem[]) => {
    assertCanCrud();
    const result = await applyInvoiceRenumberPlanInFirestore(items, actorDisplayName);
    setToastMessage(
      `Updated ${result.updatedPackages} package and ${result.updatedRegular} regular bill invoice numbers.`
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
    packageServicesCacheRef.current.delete(soldPackageId);
    inFlightServiceSigsRef.current.delete(soldPackageId);
    setServicesCacheVersion((v) => v + 1);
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
      <div className="min-h-screen bg-[#f6f4ec] flex items-center justify-center p-6">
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
    branchId: activeManagerBranchDetails?.id || staffAccess.branchId || DEFAULT_BRANCH_ID,
    branch: staffAccess.isOwner
      ? `All Branches (${db.branches.length})`
      : activeManagerBranchDetails?.name || staffAccess.branchName || DEFAULT_BRANCH_NAME,
    branchCode: activeManagerBranchDetails?.code,
    branchAddress: activeManagerBranchDetails?.address,
    branchPhone: activeManagerBranchDetails?.phone,
    branchGstin: activeManagerBranchDetails?.gstin,
    branchLogoDataUrl: activeManagerBranchDetails?.logoDataUrl,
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
    { id: 'invoice-history', label: 'Invoice History', icon: History },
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
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg overflow-hidden bg-[#335c67] shrink-0">
              <img
                src="/assets/aistudio/image_f62719ea_0c369de1.png"
                alt="Salon Package Manager"
                className="w-full h-full object-contain scale-[1.32]"
              />
            </span>
            <span className="font-display text-sm font-semibold text-white tracking-tight leading-tight">
              Salon Package Manager
            </span>
          </div>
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
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-[#e09f3e] text-[#1f3940] font-semibold'
                    : 'text-[#e8eff0] hover:text-white hover:bg-naturals-900'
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
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#f6f4ec] flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-naturals-900 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile App Header + Direct Scrollable Tabs */}
        <header className="lg:hidden sticky top-0 z-30 bg-naturals-950 text-white shadow-sm">
          <div className="px-4 h-12 flex items-center justify-between gap-3 border-b border-naturals-900">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-md overflow-hidden bg-[#335c67] shrink-0">
                <img
                  src="/assets/aistudio/image_f62719ea_0c369de1.png"
                  alt="Salon Package Manager"
                  className="w-full h-full object-contain scale-[1.32]"
                />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold leading-tight truncate">
                  Salon Package Manager
                </p>
                <p className="text-[10px] text-naturals-300 leading-tight truncate">
                  {session.name} · {session.branch}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign Out"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-naturals-200 hover:text-white hover:bg-naturals-900 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Exit</span>
            </button>
          </div>
          <nav
            aria-label="Owner mobile navigation"
            className="grid grid-cols-4 bg-white border-b border-slate-200"
          >
            {navItems
              .filter(
                (item) =>
                  item.id === 'dashboard' ||
                  item.id === 'invoice-history' ||
                  item.id === 'regular-bills' ||
                  item.id === 'customer-performance'
              )
              .map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const mobileLabel =
                  item.id === 'invoice-history'
                    ? 'Invoices'
                    : item.id === 'regular-bills'
                    ? 'Regular'
                    : item.id === 'customer-performance'
                    ? 'Perf.'
                    : item.label;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`min-w-0 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 py-2 px-1 sm:px-2 text-[10px] sm:text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'border-[#e09f3e] text-[#335c67] bg-[#fff3b0]/45'
                        : 'border-transparent text-[#5d6b70] hover:text-[#335c67]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate max-w-full">{mobileLabel}</span>
                  </button>
                );
              })}
          </nav>
        </header>

        {/* Desktop Top Bar */}
        <header className="hidden lg:flex h-16 bg-naturals-950 border-b border-naturals-900 px-8 items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-naturals-200 whitespace-nowrap">Owner Dashboard</span>
            <span className="text-naturals-400" aria-hidden="true">
              /
            </span>
            <h1 className="font-display font-semibold text-white truncate">
              {activeTab === 'dashboard'
                ? 'Dashboard'
                : activeTab === 'invoice-history'
                ? 'Invoice History'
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

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-naturals-200 whitespace-nowrap">
              {session.branch}
            </span>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-4 pb-24 lg:py-6 max-w-[1400px] w-full mx-auto">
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
              branchFilter={ownerBranchFilter}
              onBranchFilterChange={setOwnerBranchFilter}
              selectedDate={ownerSelectedDate}
              onSelectedDateChange={setOwnerSelectedDate}
              mobilePeriodFilter={ownerMobilePeriodFilter}
              onMobilePeriodFilterChange={setOwnerMobilePeriodFilter}
              isMobileViewport={isMobileViewport}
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
              branchFilter={ownerBranchFilter}
              onBranchFilterChange={setOwnerBranchFilter}
              servicesCacheRef={packageServicesCacheRef}
            />
          ) : activeTab === 'branches' ? (
            <BranchesView
              branches={db.branches}
              managers={db.managers}
              soldPackages={db.soldPackages}
              regularInvoices={db.regularInvoices}
              customers={db.customers}
              canCrud={isOwnerUser}
              canAssignLegacy={canCrud}
              onCreateBranch={handleCreateBranch}
              onUpdateBranch={handleUpdateBranch}
              onDeleteBranch={handleDeleteBranch}
              onAssignLegacyRecords={handleAssignLegacyRecords}
              onFixInvoiceNumbers={handleFixInvoiceNumbers}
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
          ) : activeTab === 'invoice-history' ? (
            <OwnerInvoiceHistoryView
              soldPackages={db.soldPackages}
              managers={db.managers}
              owners={db.owners}
              branches={db.branches}
              canCrud={canCrud}
              branchFilter={ownerBranchFilter}
              onBranchFilterChange={setOwnerBranchFilter}
              selectedMonth={ownerSelectedMonth}
              onSelectedMonthChange={setOwnerSelectedMonth}
              selectedYear={ownerSelectedYear}
              onSelectedYearChange={setOwnerSelectedYear}
              selectedDate={ownerSelectedDate}
              onSelectedDateChange={setOwnerSelectedDate}
              mobilePeriodFilter={ownerMobilePeriodFilter}
              onMobilePeriodFilterChange={setOwnerMobilePeriodFilter}
              isMobileViewport={isMobileViewport}
              onOpenHistory={(sold) => setSelectedHistoryPackage(sold)}
              onImportPackages={handleImportPackages}
              onUpdatePackage={handleOwnerUpdatePackage}
              onDeletePackage={handleOwnerDeletePackage}
              servicesCacheRef={packageServicesCacheRef}
              servicesCacheVersion={servicesCacheVersion}
              isHydratingServices={hydratingServicesCount > 0}
            />
          ) : (
            <OwnerDashboardView
              soldPackages={db.soldPackages}
              regularInvoices={db.regularInvoices}
              branches={db.branches}
              selectedMonth={ownerSelectedMonth}
              onSelectedMonthChange={setOwnerSelectedMonth}
              selectedYear={ownerSelectedYear}
              onSelectedYearChange={setOwnerSelectedYear}
              selectedDate={ownerSelectedDate}
              onSelectedDateChange={setOwnerSelectedDate}
              servicesCacheRef={packageServicesCacheRef}
              servicesCacheVersion={servicesCacheVersion}
              onClearFilters={() => {
                setOwnerSelectedMonth('all');
                setOwnerSelectedYear('all');
                setOwnerSelectedDate('');
              }}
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
        canCrud={canCrud}
        onEditService={(pkg, serviceId) => {
          setSelectedHistoryPackage(null);
          setHistoryEditTarget({
            pkg,
            focusServiceId: serviceId ?? null,
          });
        }}
        onClose={() => setSelectedHistoryPackage(null)}
      />

      <OwnerEditPackageModal
        soldPackage={historyEditTarget?.pkg ?? null}
        focusServiceId={historyEditTarget?.focusServiceId ?? null}
        branches={db.branches}
        onClose={() => setHistoryEditTarget(null)}
        onSave={handleOwnerUpdatePackage}
      />

      {/* Sticky Mobile Footer Totals Bar (shown across all Owner tabs) */}
      {(() => {
        const useSyncedPeriodFooter =
          activeTab === 'dashboard' ||
          activeTab === 'invoice-history' ||
          activeTab === 'regular-bills';

        return (
          <>
            <footer
              aria-label="Owner summary footer bar"
              className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-[0_-2px_10px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
            >
              <button
                type="button"
                onClick={() => setIsOwnerMobileSummaryOpen(true)}
                aria-label="View full revenue and package summary"
                className="w-full grid grid-cols-4 divide-x divide-slate-200 text-center cursor-pointer active:bg-slate-50 transition-colors"
              >
                {useSyncedPeriodFooter ? (
                  <>
                    <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
                      <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-slate-500 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                        PKG({ownerMobilePeriodStats.totalSoldCount})
                      </span>
                      <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums truncate max-w-full mt-0.5">
                        {formatCurrency(ownerMobilePeriodStats.packagesValue)}
                      </span>
                    </div>

                    <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
                      <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-slate-500 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                        USED({ownerMobilePeriodStats.serviceEntriesCount})
                      </span>
                      <span className="text-xs font-mono font-semibold text-naturals-700 tabular-nums truncate max-w-full mt-0.5">
                        {formatCurrency(ownerMobilePeriodStats.servicesUsedValue)}
                      </span>
                    </div>

                    <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
                      <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-emerald-700 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                        REG({ownerMobilePeriodStats.regularCount})
                      </span>
                      <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums truncate max-w-full mt-0.5">
                        {formatCurrency(ownerMobilePeriodStats.regularTotal)}
                      </span>
                    </div>

                    <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0 bg-sky-50/70">
                      <span className="text-[9.5px] sm:text-[10px] font-semibold uppercase tracking-tight sm:tracking-wide text-sky-700 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                        TOTAL({ownerMobilePeriodStats.totalInvoiceCount})
                      </span>
                      <span className="text-xs font-mono font-bold text-sky-800 tabular-nums truncate max-w-full mt-0.5">
                        {formatCurrency(ownerMobilePeriodStats.totalRevenue)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
                      <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-slate-500 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                        PKG({ownerFooterStats.totalSoldCount})
                      </span>
                      <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums truncate max-w-full mt-0.5">
                        {formatCurrency(ownerFooterStats.totalPackagesValue)}
                      </span>
                    </div>

                    <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
                      <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-slate-500 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                        USED({ownerFooterStats.monthServiceEntriesCount})
                      </span>
                      <span className="text-xs font-mono font-semibold text-naturals-700 tabular-nums truncate max-w-full mt-0.5">
                        {formatCurrency(ownerFooterStats.monthServicesUsedValue)}
                      </span>
                    </div>

                    <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
                      <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-emerald-700 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                        MONTH({ownerFooterStats.monthTotalInvoices})
                      </span>
                      <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums truncate max-w-full mt-0.5">
                        {formatCurrency(ownerFooterStats.monthTotalRevenue)}
                      </span>
                    </div>

                    <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0 bg-sky-50/70">
                      <span className="text-[9.5px] sm:text-[10px] font-semibold uppercase tracking-tight sm:tracking-wide text-sky-700 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                        TODAY({ownerFooterStats.todayTotalInvoices})
                      </span>
                      <span className="text-xs font-mono font-bold text-sky-800 tabular-nums truncate max-w-full mt-0.5">
                        {formatCurrency(ownerFooterStats.todayTotalRevenue)}
                      </span>
                    </div>
                  </>
                )}
              </button>
            </footer>

            {/* Mobile Owner Summary Bottom Sheet */}
            {isOwnerMobileSummaryOpen && (
              <div
                className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50"
                role="dialog"
                aria-modal="true"
                aria-labelledby="mobile-owner-summary-title"
                onClick={() => setIsOwnerMobileSummaryOpen(false)}
              >
                <div
                  className="w-full bg-white rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                    <div>
                      <h2
                        id="mobile-owner-summary-title"
                        className="font-display text-base font-semibold text-slate-900"
                      >
                        {useSyncedPeriodFooter
                          ? `${ownerMobilePeriodStats.shortPeriodTitle} · ${ownerActiveBranchLabel}`
                          : `Summary · ${ownerActiveBranchLabel}`}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {useSyncedPeriodFooter
                          ? ownerMobilePeriodStats.periodLabel
                          : `${ownerFooterStats.monthLabel} · Today: ${ownerFooterStats.todayLabel}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsOwnerMobileSummaryOpen(false)}
                      aria-label="Close summary"
                      className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {useSyncedPeriodFooter ? (
                    <div className="grid grid-cols-2 gap-px bg-slate-200">
                      <div className="bg-white p-4 flex flex-col justify-between gap-1">
                        <span className="text-xs font-medium text-slate-500">
                          Packages Value
                        </span>
                        <span className="font-display text-xl font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(ownerMobilePeriodStats.packagesValue)}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {ownerMobilePeriodStats.totalSoldCount} sold (
                          {ownerMobilePeriodStats.activePackagesCount} active,{' '}
                          {ownerMobilePeriodStats.closedPackagesCount} closed)
                        </span>
                      </div>

                      <div className="bg-white p-4 flex flex-col justify-between gap-1">
                        <span className="text-xs font-medium text-slate-500">
                          Total Services Used
                        </span>
                        <span className="font-display text-xl font-semibold text-naturals-700 tabular-nums">
                          {formatCurrency(ownerMobilePeriodStats.servicesUsedValue)}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {ownerMobilePeriodStats.serviceEntriesCount} existing{' '}
                          {ownerMobilePeriodStats.serviceEntriesCount === 1
                            ? 'redemption'
                            : 'redemptions'}
                        </span>
                      </div>

                      <div className="bg-white p-4 flex flex-col justify-between gap-1">
                        <span className="text-xs font-medium text-emerald-700">
                          Regular Bills
                        </span>
                        <span className="font-display text-xl font-semibold text-emerald-700 tabular-nums">
                          {formatCurrency(ownerMobilePeriodStats.regularTotal)}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {ownerMobilePeriodStats.regularCount}{' '}
                          {ownerMobilePeriodStats.regularCount === 1 ? 'bill' : 'bills'}{' '}
                          issued
                        </span>
                      </div>

                      <div className="bg-sky-50/70 p-4 flex flex-col justify-between gap-1">
                        <span className="text-xs font-semibold text-sky-800">
                          Total Revenue
                        </span>
                        <span className="font-display text-xl font-semibold text-sky-800 tabular-nums">
                          {formatCurrency(ownerMobilePeriodStats.totalRevenue)}
                        </span>
                        <span className="text-[11px] text-sky-700 tabular-nums">
                          {ownerMobilePeriodStats.totalInvoiceCount} invoices (
                          {ownerMobilePeriodStats.totalSoldCount} pkg +{' '}
                          {ownerMobilePeriodStats.serviceEntriesCount} used +{' '}
                          {ownerMobilePeriodStats.regularCount} reg)
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-px bg-slate-200">
                      <div className="bg-white p-4 flex flex-col justify-between gap-1">
                        <span className="text-xs font-medium text-slate-500">
                          Total Packages Value
                        </span>
                        <span className="font-display text-xl font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(ownerFooterStats.totalPackagesValue)}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {ownerFooterStats.totalSoldCount} sold (
                          {ownerFooterStats.activePackagesCount} active,{' '}
                          {ownerFooterStats.closedPackagesCount} closed)
                        </span>
                      </div>

                      <div className="bg-white p-4 flex flex-col justify-between gap-1">
                        <span className="text-xs font-medium text-slate-500">
                          Total Services Used · {ownerFooterStats.monthLabel}
                        </span>
                        <span className="font-display text-xl font-semibold text-naturals-700 tabular-nums">
                          {formatCurrency(ownerFooterStats.monthServicesUsedValue)}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {ownerFooterStats.monthServiceEntriesCount} existing{' '}
                          {ownerFooterStats.monthServiceEntriesCount === 1
                            ? 'redemption'
                            : 'redemptions'}
                        </span>
                      </div>

                      <div className="bg-white p-4 flex flex-col justify-between gap-1">
                        <span className="text-xs font-medium text-emerald-700">
                          Revenue · {ownerFooterStats.monthLabel}
                        </span>
                        <span className="font-display text-xl font-semibold text-emerald-700 tabular-nums">
                          {formatCurrency(ownerFooterStats.monthTotalRevenue)}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          {ownerFooterStats.monthTotalInvoices} invoices (
                          {ownerFooterStats.monthPackagesCount} pkg +{' '}
                          {ownerFooterStats.monthServiceEntriesCount} used +{' '}
                          {ownerFooterStats.monthRegularCount} reg)
                        </span>
                      </div>

                      <div className="bg-sky-50/70 p-4 flex flex-col justify-between gap-1">
                        <span className="text-xs font-semibold text-sky-800">
                          Revenue · Today
                        </span>
                        <span className="font-display text-xl font-semibold text-sky-800 tabular-nums">
                          {formatCurrency(ownerFooterStats.todayTotalRevenue)}
                        </span>
                        <span className="text-[11px] text-sky-700 tabular-nums">
                          {ownerFooterStats.todayTotalInvoices} invoices (
                          {ownerFooterStats.todayPackagesCount} pkg +{' '}
                          {ownerFooterStats.todayServiceEntriesCount} used +{' '}
                          {ownerFooterStats.todayRegularCount} reg)
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
}
