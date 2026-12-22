import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  History,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  Package,
  ReceiptText,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { fetchSoldPackageServices } from '../data/salonDataClient';
import {
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  getSoldPackageServicesUsed,
  getTodayDateInputValue,
  normalizeMobile,
  parseDateToYmd,
} from '../data/salonStore';
import {
  ManagerSession,
  RegularInvoice,
  SalonBranch,
  SalonDatabaseState,
  SoldPackage,
  SoldServiceItem,
} from '../types/salon';
import {
  buildWhatsAppChatUrl,
  buildWhatsAppChatWithTextUrl,
  copyInvoiceImageOnly,
  renderThermalInvoiceBlob,
  shareInvoiceImageOnWhatsApp,
  ThermalInvoiceData,
} from '../utils/thermalInvoicePdf';
import { DateInputDDMMYY } from './DateInputDDMMYY';
import { ManagerAssignModal } from './ManagerAssignModal';
import { ManagerRegularBillModal } from './ManagerRegularBillModal';
import { SavedInvoiceModal } from './SavedInvoiceModal';
import { ServiceHistoryModal } from './ServiceHistoryModal';
import { ThermalInvoiceCard } from './ThermalInvoiceCard';

interface ManagerPortalProps {
  session: ManagerSession;
  db: SalonDatabaseState;
  onLogout: () => void;
  onUpdatePackageService: (
    soldPackageId: string,
    newServicesAmount: number,
    date: string
  ) => Promise<{ previousBalance: number; nextUsed: number; nextBalance: number }>;
  onQuickAssignPackage: (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
  }) => Promise<{ receiptNo: string; soldId: string }>;
  onCreateRegularInvoice: (payload: {
    customerMobileNo: string;
    customerName: string;
    serviceValue: number;
    date: string;
  }) => Promise<RegularInvoice>;
}

interface InvoiceSnapshot {
  soldPackageId: string;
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
  branchLogoDataUrl?: string;
  invoiceKind?: 'package' | 'regular';
}

export const ManagerPortal: React.FC<ManagerPortalProps> = ({
  session,
  db,
  onLogout,
  onUpdatePackageService,
  onQuickAssignPackage,
  onCreateRegularInvoice,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [searchedMobile, setSearchedMobile] = useState<string | null>(null);
  const [searchError, setSearchError] = useState('');

  const [selectedSoldId, setSelectedSoldId] = useState<string>('');
  const [newServicesAmount, setNewServicesAmount] = useState('');
  const [serviceDate, setServiceDate] = useState(getTodayDateInputValue());
  const [updateError, setUpdateError] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [invoiceSnapshot, setInvoiceSnapshot] = useState<InvoiceSnapshot | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const invoiceBlobRef = useRef<Blob | null>(null);

  useEffect(() => {
    invoiceBlobRef.current = null;
    if (!invoiceSnapshot) return;
    let cancelled = false;
    void renderThermalInvoiceBlob(invoiceSnapshot)
      .then((blob) => {
        if (!cancelled) {
          invoiceBlobRef.current = blob;
        }
      })
      .catch(() => {
        // Fallback renders on click if pre-render fails
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceSnapshot]);

  const [activeTab, setActiveTab] = useState<'dashboard' | 'packages' | 'regular-bills'>(
    'dashboard'
  );
  const [isTodaySummaryOpen, setIsTodaySummaryOpen] = useState(false);

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isRegularBillModalOpen, setIsRegularBillModalOpen] = useState(false);
  const [viewingRegularInvoice, setViewingRegularInvoice] = useState<
    (ThermalInvoiceData & { savedAt?: string; recordedBy?: string }) | null
  >(null);
  const [historyPackage, setHistoryPackage] = useState<SoldPackage | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [todayYmd, setTodayYmd] = useState<string>(() => getTodayDateInputValue());
  const [hydratedServices, setHydratedServices] = useState<
    Record<string, { sig: string; items: SoldServiceItem[] }>
  >({});
  const hydratedSigsRef = useRef<Record<string, string>>({});
  const inFlightSigsRef = useRef<Record<string, string>>({});

  useEffect(() => {
    const syncToday = () => {
      const next = getTodayDateInputValue();
      setTodayYmd((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('focus', syncToday);
    return () => window.removeEventListener('focus', syncToday);
  }, []);

  useEffect(() => {
    const toFetch = db.soldPackages.filter((pkg) => {
      if (pkg.services.length > 0) return false;
      if (pkg.servicesCount <= 0 && pkg.servicesUsedTotal <= 0) return false;
      const assignedToday = parseDateToYmd(pkg.assignedAt) === todayYmd;
      const updatedToday = pkg.updatedAt
        ? parseDateToYmd(pkg.updatedAt) === todayYmd
        : false;
      if (!assignedToday && !updatedToday) return false;
      const sig = `${pkg.servicesCount}:${pkg.servicesUsedTotal}:${pkg.updatedAt || ''}`;
      if (hydratedSigsRef.current[pkg.id] === sig) return false;
      if (inFlightSigsRef.current[pkg.id] === sig) return false;
      return true;
    });

    if (toFetch.length === 0) return;

    toFetch.forEach((pkg) => {
      const sig = `${pkg.servicesCount}:${pkg.servicesUsedTotal}:${pkg.updatedAt || ''}`;
      inFlightSigsRef.current[pkg.id] = sig;

      fetchSoldPackageServices(pkg.id)
        .then((items) => {
          if (inFlightSigsRef.current[pkg.id] === sig) {
            delete inFlightSigsRef.current[pkg.id];
          }
          if (items.length > 0) {
            hydratedSigsRef.current[pkg.id] = sig;
          }
          setHydratedServices((prev) => ({
            ...prev,
            [pkg.id]: { sig, items },
          }));
        })
        .catch((err) => {
          if (inFlightSigsRef.current[pkg.id] === sig) {
            delete inFlightSigsRef.current[pkg.id];
          }
          console.error('Failed to load today service items for package:', pkg.id, err);
        });
    });
  }, [db.soldPackages, todayYmd]);

  const todayStats = useMemo(() => {
    let totalPackageValueToday = 0;
    let newPackagesCount = 0;
    let totalServiceValueToday = 0;
    let serviceEntriesCount = 0;

    for (const pkg of db.soldPackages) {
      const assignedToday = parseDateToYmd(pkg.assignedAt) === todayYmd;
      if (assignedToday) {
        totalPackageValueToday += Number(pkg.packageValue) || 0;
        newPackagesCount += 1;
      }

      const items =
        pkg.services.length > 0
          ? pkg.services
          : hydratedServices[pkg.id]?.items ?? [];

      if (items.length > 0) {
        for (const srv of items) {
          const srvDate = parseDateToYmd(srv.date || srv.createdAt || pkg.assignedAt);
          if (srvDate === todayYmd) {
            const amount = Number(srv.priceInclGst) || 0;
            if (amount > 0) {
              totalServiceValueToday += amount;
              serviceEntriesCount += 1;
            }
          }
        }
      } else if (assignedToday && Number(pkg.servicesUsedTotal) > 0) {
        // Fallback so initial services redeemed on packages sold today count immediately
        totalServiceValueToday += Number(pkg.servicesUsedTotal) || 0;
        serviceEntriesCount += Math.max(1, Number(pkg.servicesCount) || 1);
      }
    }

    let regularBillsToday = 0;
    let regularBillsCount = 0;
    for (const inv of db.regularInvoices) {
      const invDate = parseDateToYmd(inv.date || inv.createdAt);
      if (invDate === todayYmd) {
        regularBillsToday += Number(inv.serviceValue) || 0;
        regularBillsCount += 1;
      }
    }

    return {
      totalPackageValueToday,
      newPackagesCount,
      totalServiceValueToday,
      serviceEntriesCount,
      regularBillsToday,
      regularBillsCount,
      totalSaleToday: totalPackageValueToday + regularBillsToday,
    };
  }, [db.soldPackages, db.regularInvoices, todayYmd, hydratedServices]);

  useEffect(() => {
    if (!statusBanner) return;
    const timer = window.setTimeout(() => setStatusBanner(null), 4500);
    return () => window.clearTimeout(timer);
  }, [statusBanner]);

  const matchingPackages = useMemo(() => {
    if (!searchedMobile) return [];
    const matches = db.soldPackages.filter(
      (sp) => sp.customerMobileNo === searchedMobile
    );
    return [...matches].sort((a, b) => {
      const aActive =
        a.serviceValue > 0 && a.serviceValue - getSoldPackageServicesUsed(a) > 0;
      const bActive =
        b.serviceValue > 0 && b.serviceValue - getSoldPackageServicesUsed(b) > 0;
      if (aActive !== bActive) {
        return aActive ? -1 : 1;
      }
      const timeA = new Date(a.assignedAt).getTime() || 0;
      const timeB = new Date(b.assignedAt).getTime() || 0;
      return timeB - timeA;
    });
  }, [db.soldPackages, searchedMobile]);

  useEffect(() => {
    if (matchingPackages.length > 0) {
      const stillExists = matchingPackages.some((p) => p.id === selectedSoldId);
      if (!stillExists) {
        const preferred =
          matchingPackages.find(
            (p) => p.serviceValue - getSoldPackageServicesUsed(p) > 0
          ) ?? matchingPackages[0];
        setSelectedSoldId(preferred.id);
      }
    } else {
      setSelectedSoldId('');
    }
  }, [matchingPackages, selectedSoldId]);

  const activePackage: SoldPackage | null = useMemo(
    () => matchingPackages.find((p) => p.id === selectedSoldId) ?? matchingPackages[0] ?? null,
    [matchingPackages, selectedSoldId]
  );

  const executeLookup = (rawMobile: string) => {
    const clean = normalizeMobile(rawMobile);
    setSearchInput(clean);
    if (clean.length < 10) {
      setSearchError('Enter a 10-digit customer mobile number to search.');
      setSearchedMobile(null);
      setInvoiceSnapshot(null);
      return;
    }
    setSearchError('');
    setSearchedMobile(clean);
    setNewServicesAmount('');
    setServiceDate(getTodayDateInputValue());
    setUpdateError('');
    setInvoiceSnapshot(null);
    setShareNote(null);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeLookup(searchInput);
  };

  const handleSearchInputChange = (val: string) => {
    const clean = normalizeMobile(val);
    setSearchInput(clean);
    if (searchError) setSearchError('');
    if (clean.length === 10) {
      setSearchedMobile(clean);
      setNewServicesAmount('');
      setServiceDate(getTodayDateInputValue());
      setUpdateError('');
      setInvoiceSnapshot(null);
    } else if (searchedMobile && clean !== searchedMobile) {
      setSearchedMobile(null);
      setInvoiceSnapshot(null);
    }
  };

  const handleUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePackage || isUpdating) return;

    const amount = Number(newServicesAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setUpdateError('Enter a valid New Services Amount greater than 0.');
      return;
    }
    if (!serviceDate) {
      setUpdateError('Select a valid Date.');
      return;
    }

    setIsUpdating(true);
    setUpdateError('');
    try {
      const { previousBalance, nextUsed, nextBalance } = await onUpdatePackageService(
        activePackage.id,
        amount,
        serviceDate
      );

      setNewServicesAmount('');
      setInvoiceSnapshot({
        soldPackageId: activePackage.id,
        customerName: activePackage.customerName,
        customerMobileNo: activePackage.customerMobileNo,
        receiptNo: activePackage.receiptNo,
        packageName: formatPackagePayGetLabel(
          activePackage.packageValue,
          activePackage.serviceValue
        ),
        previousBalance,
        servicesValueUsed: nextUsed,
        balanceServicesValue: nextBalance,
        latestServiceAmount: amount,
        date: serviceDate,
        actionType: 'updated',
        branchId: session.branchId,
        branchName: session.branch,
        branchAddress: session.branchAddress,
        branchPhone: session.branchPhone,
        branchGstin: session.branchGstin,
        branchLogoDataUrl: session.branchLogoDataUrl,
      });
      setStatusBanner(
        `Package updated for ${activePackage.customerName}. Balance Services Value: ${formatCurrency(nextBalance)}.`
      );
    } catch (err) {
      setUpdateError(
        err instanceof Error ? err.message : 'Unable to update package. Please retry.'
      );
    } finally {
      setIsUpdating(false);
    }
  };

  const handleQuickAssignSubmit = async (payload: {
    customerMobileNo: string;
    customerName: string;
    payAmount: number;
    getAmount: number;
    servicesValue: number;
    date: string;
  }) => {
    const { receiptNo, soldId } = await onQuickAssignPackage(payload);
    setSearchInput(payload.customerMobileNo);
    setSearchedMobile(payload.customerMobileNo);
    setSelectedSoldId(soldId);

    const balance = payload.getAmount - payload.servicesValue;
    setInvoiceSnapshot({
      soldPackageId: soldId,
      customerName: payload.customerName,
      customerMobileNo: payload.customerMobileNo,
      receiptNo,
      packageName: formatPackagePayGetLabel(payload.payAmount, payload.getAmount),
      previousBalance: payload.getAmount,
      servicesValueUsed: payload.servicesValue,
      balanceServicesValue: balance,
      latestServiceAmount: payload.servicesValue,
      date: payload.date,
      actionType: 'assigned',
      branchId: session.branchId,
      branchName: session.branch,
      branchAddress: session.branchAddress,
      branchPhone: session.branchPhone,
      branchGstin: session.branchGstin,
      branchLogoDataUrl: session.branchLogoDataUrl,
    });

    setStatusBanner(
      `Assigned new package to ${payload.customerName} (${payload.customerMobileNo}).`
    );
  };

  const handleRegularBillSubmit = async (payload: {
    customerMobileNo: string;
    customerName: string;
    serviceValue: number;
    date: string;
  }) => {
    const created = await onCreateRegularInvoice(payload);
    setSearchInput(created.customerMobileNo);
    setSearchedMobile(created.customerMobileNo);
    setInvoiceSnapshot({
      soldPackageId: created.id,
      customerName: created.customerName,
      customerMobileNo: created.customerMobileNo,
      receiptNo: created.receiptNo,
      packageName: 'Regular Service',
      previousBalance: 0,
      servicesValueUsed: created.serviceValue,
      balanceServicesValue: 0,
      latestServiceAmount: created.serviceValue,
      date: created.date,
      actionType: 'updated',
      branchId: session.branchId,
      branchName: session.branch,
      branchAddress: session.branchAddress,
      branchPhone: session.branchPhone,
      branchGstin: session.branchGstin,
      branchLogoDataUrl: session.branchLogoDataUrl,
      invoiceKind: 'regular',
    });
    setStatusBanner(
      `Regular bill ${created.receiptNo} saved for ${created.customerName} (${formatCurrency(created.serviceValue)}).`
    );
  };

  const handleShareWhatsApp = () => {
    if (!invoiceSnapshot) return;
    setShareNote('Copying invoice image & opening WhatsApp chat…');
    void copyInvoiceImageOnly(invoiceSnapshot, invoiceBlobRef.current).then((status) => {
      if (status === 'copied') {
        setShareNote(
          `Invoice image copied & chat opened for ${invoiceSnapshot.customerMobileNo}. Press Ctrl+V (Paste) in WhatsApp to send.`
        );
      } else if (status === 'downloaded') {
        setShareNote(
          `Invoice image saved & chat opened for ${invoiceSnapshot.customerMobileNo}. Attach the saved PNG in WhatsApp to send.`
        );
      } else {
        setShareNote('Unable to prepare invoice image. Please try again.');
      }
    });
  };

  const handleMobileShareWhatsApp = async () => {
    if (!invoiceSnapshot) return;
    const result = await shareInvoiceImageOnWhatsApp(
      invoiceSnapshot,
      invoiceBlobRef.current
    );
    setShareNote(result.message);
  };

  const isMobileDevice =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const canNativeFileShare =
    isMobileDevice &&
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function';

  const handleReturnToSearchHome = () => {
    setInvoiceSnapshot(null);
    setShareNote(null);
    setSearchedMobile(null);
    setSearchInput('');
    setSelectedSoldId('');
    setNewServicesAmount('');
    setUpdateError('');
    setSearchError('');
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

  const managerBranchesForHistory: SalonBranch[] = useMemo(
    () =>
      db.branches.length > 0
        ? db.branches
        : [
            {
              id: session.branchId,
              name: session.branch,
              code: session.branchCode,
              address: session.branchAddress,
              phone: session.branchPhone,
              gstin: session.branchGstin,
              logoDataUrl: session.branchLogoDataUrl,
              createdAt: session.loggedInAt,
            },
          ],
    [db.branches, session]
  );

  const servicesUsed = activePackage ? getSoldPackageServicesUsed(activePackage) : 0;
  const balanceServices = activePackage ? activePackage.serviceValue - servicesUsed : 0;
  const activeMatchesCount = useMemo(
    () =>
      matchingPackages.filter(
        (p) => p.serviceValue > 0 && p.serviceValue - getSoldPackageServicesUsed(p) > 0
      ).length,
    [matchingPackages]
  );
  const closedMatchesCount = matchingPackages.length - activeMatchesCount;

  const currentMonthPrefix = todayYmd.slice(0, 7);
  const currentMonthLabel = useMemo(() => {
    const [yr, mo] = currentMonthPrefix.split('-').map(Number);
    if (!yr || !mo) return 'Current Month';
    const d = new Date(yr, mo - 1, 1);
    return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }, [currentMonthPrefix]);

  const currentMonthPackages = useMemo(() => {
    return db.soldPackages
      .filter((pkg) => {
        const ymd = parseDateToYmd(pkg.assignedAt);
        return Boolean(ymd && ymd.startsWith(currentMonthPrefix));
      })
      .sort((a, b) => {
        const timeA = new Date(a.assignedAt).getTime() || 0;
        const timeB = new Date(b.assignedAt).getTime() || 0;
        return timeB - timeA;
      });
  }, [db.soldPackages, currentMonthPrefix]);

  const currentMonthPackageValueTotal = useMemo(
    () => currentMonthPackages.reduce((acc, pkg) => acc + (Number(pkg.packageValue) || 0), 0),
    [currentMonthPackages]
  );

  const currentMonthRegularBills = useMemo(() => {
    return db.regularInvoices
      .filter((inv) => {
        const ymd = parseDateToYmd(inv.date || inv.createdAt);
        return Boolean(ymd && ymd.startsWith(currentMonthPrefix));
      })
      .sort((a, b) => {
        const cmp = (b.date || '').localeCompare(a.date || '');
        if (cmp !== 0) return cmp;
        return (new Date(b.createdAt).getTime() || 0) - (new Date(a.createdAt).getTime() || 0);
      });
  }, [db.regularInvoices, currentMonthPrefix]);

  const currentMonthRegularTotal = useMemo(
    () =>
      currentMonthRegularBills.reduce(
        (acc, inv) => acc + (Number(inv.serviceValue) || 0),
        0
      ),
    [currentMonthRegularBills]
  );

  const navItems: {
    id: 'dashboard' | 'packages' | 'regular-bills';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'packages', label: 'Packages', icon: Package },
    { id: 'regular-bills', label: 'Regular Bills', icon: ReceiptText },
  ];

  const sidebarContent = (
    <div className="h-full flex flex-col justify-between bg-naturals-950 text-naturals-100">
      <div>
        <div className="px-5 h-16 flex items-center justify-between border-b border-naturals-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg overflow-hidden bg-[#0c1a2e] shrink-0">
              <img
                src="/assets/aistudio/image_53519acc_50bacfdd.jpg"
                alt="Salon Package Manager"
                className="w-full h-full object-cover scale-[1.16]"
              />
            </span>
            <span className="font-display text-sm font-semibold text-white tracking-tight leading-tight">
              Salon Package Manager
            </span>
          </div>
        </div>

        <nav aria-label="Manager sidebar navigation" className="p-3 space-y-1">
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

      <div className="p-4 border-t border-naturals-900 space-y-3">
        <div className="px-2">
          <p className="text-sm font-medium text-white truncate">{session.name}</p>
          <p className="text-xs font-mono text-naturals-300 truncate mt-0.5">
            @{session.username}
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={onLogout}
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
    <div className="min-h-screen bg-[#f5f7fa] flex print:bg-white">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-naturals-900 sticky top-0 h-screen print:hidden">
        {sidebarContent}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile App Header + Direct Tabs */}
        <header className="lg:hidden sticky top-0 z-30 bg-naturals-950 text-white shadow-sm print:hidden">
          <div className="px-4 h-12 flex items-center justify-between gap-3 border-b border-naturals-900">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-md overflow-hidden bg-[#0c1a2e] shrink-0">
                <img
                  src="/assets/aistudio/image_53519acc_50bacfdd.jpg"
                  alt="Salon Package Manager"
                  className="w-full h-full object-cover scale-[1.16]"
                />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold leading-tight truncate">
                  {session.branch}
                </p>
                <p className="text-[10px] text-naturals-300 leading-tight truncate">
                  {session.name}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign Out"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-naturals-200 hover:text-white hover:bg-naturals-900 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Exit</span>
            </button>
          </div>
          <nav
            aria-label="Manager mobile navigation"
            className="grid grid-cols-3 bg-white border-b border-slate-200"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-naturals-700 text-naturals-700 bg-naturals-50/60'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Desktop Top Bar */}
        <header className="hidden lg:flex h-16 bg-white border-b border-slate-200 px-8 items-center justify-between gap-4 sticky top-0 z-30 print:hidden">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-500 whitespace-nowrap">Manager Dashboard</span>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <h1 className="font-display font-semibold text-slate-900 truncate">
              {activeTab === 'dashboard'
                ? 'Dashboard'
                : activeTab === 'packages'
                ? 'Packages'
                : 'Regular Bills'}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-500 whitespace-nowrap">
              {session.branch}
            </span>
          </div>
        </header>

        {activeTab === 'packages' ? (
          <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-24 lg:py-6 print:hidden">
            <section
              aria-label="Current month packages reference table"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Packages · {currentMonthLabel}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Current month reference only · {currentMonthPackages.length}{' '}
                    {currentMonthPackages.length === 1 ? 'package' : 'packages'} ·{' '}
                    {formatCurrency(currentMonthPackageValueTotal)} received
                  </p>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  Read-only reference
                </span>
              </div>

              {currentMonthPackages.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <p className="text-sm font-medium text-slate-900">
                    No packages for {currentMonthLabel} yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Packages assigned in the current month will appear here for reference.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                        <th className="py-3 px-5 whitespace-nowrap">Date</th>
                        <th className="py-3 px-5 whitespace-nowrap">Receipt No</th>
                        <th className="py-3 px-5 whitespace-nowrap">Customer</th>
                        <th className="py-3 px-5 whitespace-nowrap">Package</th>
                        <th className="py-3 px-5 text-right whitespace-nowrap">Used</th>
                        <th className="py-3 px-5 text-right whitespace-nowrap">Balance</th>
                        <th className="py-3 px-5 whitespace-nowrap">Status</th>
                        <th className="py-3 px-5 text-right whitespace-nowrap">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {currentMonthPackages.map((pkg) => {
                        const used = getSoldPackageServicesUsed(pkg);
                        const balance = pkg.serviceValue - used;
                        const isActive = pkg.serviceValue > 0 && balance > 0;
                        return (
                          <tr key={pkg.id} className="hover:bg-slate-50/90 transition-colors">
                            <td className="py-3.5 px-5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                              {formatDateShort(pkg.assignedAt)}
                            </td>
                            <td className="py-3.5 px-5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                              {pkg.receiptNo}
                            </td>
                            <td className="py-3.5 px-5 whitespace-nowrap">
                              <span className="font-medium text-slate-900 block">
                                {pkg.customerName}
                              </span>
                              <span className="text-xs font-mono tabular-nums text-slate-500">
                                {pkg.customerMobileNo}
                              </span>
                            </td>
                            <td className="py-3.5 px-5 text-slate-800 tabular-nums whitespace-nowrap">
                              {formatPackagePayGetLabel(pkg.packageValue, pkg.serviceValue)}
                            </td>
                            <td className="py-3.5 px-5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {formatCurrency(used)}
                            </td>
                            <td
                              className={`py-3.5 px-5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                                isActive
                                  ? 'text-naturals-700'
                                  : balance === 0
                                  ? 'text-slate-600'
                                  : 'text-amber-700'
                              }`}
                            >
                              {formatCurrency(balance)}
                            </td>
                            <td className="py-3.5 px-5 whitespace-nowrap">
                              <span
                                className={`text-xs font-medium ${
                                  isActive ? 'text-emerald-700' : 'text-slate-500'
                                }`}
                              >
                                {isActive ? 'Active' : 'Closed'}
                              </span>
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setHistoryPackage(pkg)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                                History
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </main>
        ) : activeTab === 'regular-bills' ? (
          <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-24 lg:py-6 print:hidden">
            <section
              aria-label="Current month regular bills reference table"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Regular Bills · {currentMonthLabel}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Separate from packages · {currentMonthRegularBills.length}{' '}
                    {currentMonthRegularBills.length === 1 ? 'bill' : 'bills'} ·{' '}
                    {formatCurrency(currentMonthRegularTotal)} total
                  </p>
                </div>
                <span className="text-[11px] font-medium text-slate-500">
                  Read-only reference
                </span>
              </div>

              {currentMonthRegularBills.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <p className="text-sm font-medium text-slate-900">
                    No regular bills for {currentMonthLabel} yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Regular service bills created this month will appear here for reference.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                        <th className="py-3 px-5 whitespace-nowrap">Date</th>
                        <th className="py-3 px-5 whitespace-nowrap">Bill No</th>
                        <th className="py-3 px-5 whitespace-nowrap">Customer</th>
                        <th className="py-3 px-5 text-right whitespace-nowrap">
                          Service Value (incl. GST)
                        </th>
                        <th className="py-3 px-5 text-right whitespace-nowrap">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {currentMonthRegularBills.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50/90 transition-colors">
                          <td className="py-3.5 px-5 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                            {formatDateShort(`${inv.date}T12:00:00`)}
                          </td>
                          <td className="py-3.5 px-5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                            {inv.receiptNo}
                          </td>
                          <td className="py-3.5 px-5 whitespace-nowrap">
                            <span className="font-medium text-slate-900 block">
                              {inv.customerName}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-500">
                              {inv.customerMobileNo}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                            {formatCurrency(inv.serviceValue)}
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() =>
                                setViewingRegularInvoice({
                                  invoiceKind: 'regular',
                                  customerName: inv.customerName,
                                  customerMobileNo: inv.customerMobileNo,
                                  receiptNo: inv.receiptNo,
                                  packageName: 'Regular Service',
                                  previousBalance: 0,
                                  servicesValueUsed: inv.serviceValue,
                                  balanceServicesValue: 0,
                                  latestServiceAmount: inv.serviceValue,
                                  date: parseDateToYmd(inv.date || inv.createdAt) || inv.date,
                                  actionType: 'updated',
                                  branchId: session.branchId,
                                  branchName: session.branch,
                                  branchAddress: session.branchAddress,
                                  branchPhone: session.branchPhone,
                                  branchGstin: session.branchGstin,
                                  branchLogoDataUrl: session.branchLogoDataUrl,
                                  savedAt: inv.createdAt,
                                  recordedBy: inv.createdByName,
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <ReceiptText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                              Invoice
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </main>
        ) : (
          /* Main Focused Desk Workspace */
          <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-24 lg:py-10 print:py-0 print:px-0">
            {statusBanner && (
          <div
            role="status"
            className="mb-6 px-4 py-3 bg-naturals-50 border border-naturals-200 rounded-lg flex items-center justify-between gap-3 text-sm text-naturals-900 print:hidden"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-naturals-700 shrink-0" aria-hidden="true" />
              <span>{statusBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              aria-label="Dismiss notification"
              className="p-1 text-naturals-700 hover:text-naturals-900 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Today's Totals Strip (4 KPI Cards — desktop only; mobile uses pinned footer bar) */}
        <section aria-label="Today's totals" className="hidden lg:block mb-6 print:hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-5 flex flex-col justify-between gap-1.5">
              <span className="text-xs font-medium text-slate-500">
                Total Package Value Today
              </span>
              <span className="font-display text-2xl font-semibold text-slate-900 tabular-nums tracking-tight">
                {formatCurrency(todayStats.totalPackageValueToday)}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {todayStats.newPackagesCount}{' '}
                {todayStats.newPackagesCount === 1 ? 'package' : 'packages'} sold
              </span>
            </div>

            <div className="p-5 flex flex-col justify-between gap-1.5">
              <span className="text-xs font-medium text-slate-500">
                Total Service Value Today
              </span>
              <span className="font-display text-2xl font-semibold text-naturals-700 tabular-nums tracking-tight">
                {formatCurrency(todayStats.totalServiceValueToday)}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                Package deductions · {todayStats.serviceEntriesCount}{' '}
                {todayStats.serviceEntriesCount === 1 ? 'visit' : 'visits'}
              </span>
            </div>

            <div className="p-5 flex flex-col justify-between gap-1.5">
              <span className="text-xs font-medium text-slate-500">
                Regular Bills Today
              </span>
              <span className="font-display text-2xl font-semibold text-slate-900 tabular-nums tracking-tight">
                {formatCurrency(todayStats.regularBillsToday)}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {todayStats.regularBillsCount}{' '}
                {todayStats.regularBillsCount === 1 ? 'bill' : 'bills'} issued
              </span>
            </div>

            <div className="p-5 flex flex-col justify-between gap-1.5 bg-naturals-50/60">
              <span className="text-xs font-semibold text-naturals-800">
                Total Sale Today
              </span>
              <span className="font-display text-2xl font-semibold text-naturals-900 tabular-nums tracking-tight">
                {formatCurrency(todayStats.totalSaleToday)}
              </span>
              <span className="text-xs text-naturals-700">
                Packages + Regular bills
              </span>
            </div>
          </div>
        </section>

        {/* Mobile Number Search Section */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-8 print:hidden">
          <h1 className="font-display text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight">
            Customer Package Lookup
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Enter a customer&apos;s 10-digit mobile number to view and update their package balance or assign a new package.
          </p>

          <form onSubmit={handleSearchSubmit} className="mt-5 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={searchInput}
                onChange={(e) => handleSearchInputChange(e.target.value)}
                placeholder="Enter 10-digit customer mobile number"
                aria-label="Customer mobile number"
                autoFocus
                className="w-full pl-10 pr-4 py-3 text-base font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
              />
            </div>
            <button
              type="submit"
              className="px-6 py-3 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Search
            </button>
          </form>

          {searchError && (
            <p role="alert" className="mt-2.5 text-sm text-red-600">
              {searchError}
            </p>
          )}

          <p className="mt-3 text-xs text-slate-500">
            Enter a 10-digit customer mobile number to look up an existing package or assign a new one.
          </p>
        </section>

        {/* Thermal Print Balance Service Invoice (shown immediately after Assign or Update) */}
        {invoiceSnapshot && (
          <section
            aria-label="Thermal balance service invoice"
            className="mt-6 flex flex-col items-center print:mt-0"
          >
            <ThermalInvoiceCard
              invoice={invoiceSnapshot}
              fallbackBranchName={session.branch}
            />

            {/* Share Invoice via WhatsApp & Return Actions */}
            <div className="mt-4 w-full max-w-[340px] flex items-center justify-between gap-3 print:hidden">
              {canNativeFileShare ? (
                <a
                  href={buildWhatsAppChatWithTextUrl(invoiceSnapshot)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    setShareNote(
                      `Opening WhatsApp chat for ${invoiceSnapshot.customerMobileNo} with invoice details ready to send.`
                    );
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  Share via WhatsApp
                </a>
              ) : (
                <a
                  href={buildWhatsAppChatUrl(invoiceSnapshot.customerMobileNo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleShareWhatsApp}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  Share via WhatsApp
                </a>
              )}

              <button
                type="button"
                onClick={handleReturnToSearchHome}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Done
              </button>
            </div>

            <p className="mt-2.5 w-full max-w-[340px] text-center text-[11px] text-slate-500 print:hidden">
              {shareNote ||
                (canNativeFileShare
                  ? `Opens ${invoiceSnapshot.customerMobileNo}'s WhatsApp chat directly with the bill ready to send.`
                  : 'Copies the invoice image & opens this customer’s WhatsApp chat — press Ctrl+V to attach and send.')}
            </p>
            {canNativeFileShare ? (
              <button
                type="button"
                onClick={handleMobileShareWhatsApp}
                className="mt-1.5 text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer print:hidden"
              >
                Share receipt image instead (pick contact manually)
              </button>
            ) : (
              <a
                href={buildWhatsAppChatWithTextUrl(invoiceSnapshot)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 text-[11px] font-medium text-emerald-700 hover:underline print:hidden"
              >
                Open chat with bill text instead
              </a>
            )}
          </section>
        )}

        {/* CASE 1: Mobile number is linked to one or more packages (shown when not viewing post-update invoice) */}
        {!invoiceSnapshot && searchedMobile && matchingPackages.length > 0 && activePackage && (
          <div className="mt-6 space-y-6 print:hidden">
            {/* All Packages Overview (Active + Closed) */}
            <section
              aria-label="All customer packages"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
                <div>
                  <p className="text-xs font-mono text-slate-500">
                    Mobile {searchedMobile} · {matchingPackages[0].customerName}
                  </p>
                  <h2 className="font-display text-base font-semibold text-slate-900 mt-0.5 tabular-nums">
                    All Packages ({matchingPackages.length}) — {activeMatchesCount} Active, {closedMatchesCount} Closed
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsRegularBillModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ReceiptText className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Regular Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAssignModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                    Assign new package
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4 whitespace-nowrap">Receipt & Date</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Package</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Used</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Balance</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {matchingPackages.map((mp) => {
                      const mpUsed = getSoldPackageServicesUsed(mp);
                      const mpBalance = mp.serviceValue - mpUsed;
                      const isMpActive = mp.serviceValue > 0 && mpBalance > 0;
                      const isSelected = mp.id === activePackage.id;

                      return (
                        <tr
                          key={mp.id}
                          onClick={() => {
                            setSelectedSoldId(mp.id);
                            setUpdateError('');
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-naturals-50/70'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-mono text-xs font-medium text-slate-900 block">
                              {mp.receiptNo}
                            </span>
                            <span className="font-mono text-xs tabular-nums text-slate-500">
                              {formatDateShort(mp.assignedAt)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-900 tabular-nums whitespace-nowrap">
                            {formatPackagePayGetLabel(mp.packageValue, mp.serviceValue)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatCurrency(mpUsed)}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              isMpActive
                                ? 'text-naturals-700'
                                : mpBalance === 0
                                ? 'text-slate-600'
                                : 'text-amber-700'
                            }`}
                          >
                            {formatCurrency(mpBalance)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${
                                isMpActive ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {isMpActive ? 'Active' : 'Closed'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setHistoryPackage(mp);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                              History
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section
              aria-label="Selected package details"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50">
                <div>
                  <p className="text-xs font-mono text-slate-500">
                    Selected · {activePackage.receiptNo} ({formatDateShort(activePackage.assignedAt)})
                  </p>
                  <h2 className="font-display text-lg font-semibold text-slate-900 mt-0.5">
                    {balanceServices > 0 ? 'Active Package' : 'Package Closed'}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHistoryPackage(activePackage)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Service History
                  </button>
                </div>
              </div>

            {/* 2x2 Package Summary matching attachment */}
            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-5 border-b border-slate-200">
              <div>
                <p className="text-xs font-medium text-slate-500">Customer Name</p>
                <p className="text-base font-semibold text-slate-900 mt-1">
                  {activePackage.customerName}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Package Name</p>
                <p className="text-base font-semibold text-slate-900 mt-1 tabular-nums">
                  {formatPackagePayGetLabel(
                    activePackage.packageValue,
                    activePackage.serviceValue
                  )}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Services Value Used</p>
                <p className="text-xl font-mono font-semibold text-slate-900 tabular-nums mt-1">
                  {formatCurrency(servicesUsed)}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500">Balance Services Value</p>
                <p
                  className={`text-xl font-mono font-semibold tabular-nums mt-1 ${
                    balanceServices > 0
                      ? 'text-naturals-700'
                      : balanceServices === 0
                      ? 'text-slate-600'
                      : 'text-amber-700'
                  }`}
                >
                  {formatCurrency(balanceServices)}
                </p>
                {balanceServices < 0 ? (
                  <p className="text-xs font-medium text-amber-700 mt-0.5">
                    Package Closed · Collect {formatCurrency(Math.abs(balanceServices))} extra
                  </p>
                ) : balanceServices === 0 ? (
                  <p className="text-xs font-medium text-slate-600 mt-0.5">Package Closed</p>
                ) : null}
              </div>
            </div>

            {/* Update Package Form */}
            <form onSubmit={handleUpdateSubmit} className="p-6 space-y-5">
              {updateError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
                >
                  {updateError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="new-services-amount"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    New Services Amount
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500 pointer-events-none">
                      ₹
                    </span>
                    <input
                      id="new-services-amount"
                      type="number"
                      min="1"
                      step="any"
                      value={newServicesAmount}
                      onChange={(e) => {
                        setNewServicesAmount(e.target.value);
                        if (updateError) setUpdateError('');
                      }}
                      placeholder="Enter service amount"
                      className="w-full pl-8 pr-4 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-naturals-700/20 focus:border-naturals-700"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="service-update-date"
                    className="block text-sm font-medium text-slate-800 mb-1.5"
                  >
                    Date (DD-MM-YY)
                  </label>
                  <DateInputDDMMYY
                    id="service-update-date"
                    value={serviceDate}
                    onChange={setServiceDate}
                    ariaLabel="Service update date in DD-MM-YY format"
                  />
                </div>
              </div>

              {Number(newServicesAmount) > balanceServices && (
                <p className="text-xs text-amber-700">
                  Entered amount exceeds current balance. Balance will be{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrency(balanceServices - Number(newServicesAmount))}
                  </span>{' '}
                  (Package Closed · Collect{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrency(Math.abs(balanceServices - Number(newServicesAmount)))}
                  </span>{' '}
                  extra).
                </p>
              )}

              <div className="flex items-center justify-end pt-1">
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="px-6 py-2.5 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isUpdating ? 'Updating...' : 'Update Package'}
                </button>
              </div>
            </form>
            </section>
          </div>
        )}

        {/* CASE 2: Mobile number is NOT linked to any package */}
        {!invoiceSnapshot && searchedMobile && !activePackage && (
          <section
            aria-label="No package linked"
            className="mt-6 bg-white border border-slate-200 rounded-xl p-8 text-center print:hidden"
          >
            <p className="text-xs font-mono text-slate-500">Mobile {searchedMobile}</p>
            <h2 className="font-display text-lg font-semibold text-slate-900 mt-1">
              No package linked to this mobile number
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto">
              This customer does not have any package linked yet. Assign a new package or create a regular service bill.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                Assign new package
              </button>
              <button
                type="button"
                onClick={() => setIsRegularBillModalOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ReceiptText className="w-4 h-4 text-slate-600" aria-hidden="true" />
                Regular Bill
              </button>
            </div>
          </section>
        )}
          </main>
        )}
      </div>

      <ManagerAssignModal
        isOpen={isAssignModalOpen}
        initialMobileNo={searchedMobile ?? searchInput}
        customers={db.customers}
        onClose={() => setIsAssignModalOpen(false)}
        onAssignPackage={handleQuickAssignSubmit}
      />

      <ManagerRegularBillModal
        isOpen={isRegularBillModalOpen}
        initialMobileNo={searchedMobile ?? searchInput}
        customers={db.customers}
        onClose={() => setIsRegularBillModalOpen(false)}
        onCreateRegularBill={handleRegularBillSubmit}
      />

      <SavedInvoiceModal
        invoice={viewingRegularInvoice}
        onClose={() => setViewingRegularInvoice(null)}
      />

      <ServiceHistoryModal
        soldPackage={historyPackage}
        branches={managerBranchesForHistory}
        onClose={() => setHistoryPackage(null)}
      />

      {/* Mobile Pinned Footer Totals Bar (hidden while viewing invoice or printing) */}
      {!invoiceSnapshot && (
        <footer
          aria-label="Today's totals footer bar"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-[0_-2px_10px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)] print:hidden"
        >
          <button
            type="button"
            onClick={() => setIsTodaySummaryOpen(true)}
            aria-label="View full today's summary"
            className="w-full grid grid-cols-4 divide-x divide-slate-200 text-center cursor-pointer active:bg-slate-50 transition-colors"
          >
            <div className="py-2.5 px-1 flex flex-col items-center justify-center min-w-0">
              <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500 leading-tight">
                Pkg
              </span>
              <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums truncate max-w-full mt-0.5">
                {formatCurrency(todayStats.totalPackageValueToday)}
              </span>
            </div>

            <div className="py-2.5 px-1 flex flex-col items-center justify-center min-w-0">
              <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500 leading-tight">
                Used
              </span>
              <span className="text-xs font-mono font-semibold text-naturals-700 tabular-nums truncate max-w-full mt-0.5">
                {formatCurrency(todayStats.totalServiceValueToday)}
              </span>
            </div>

            <div className="py-2.5 px-1 flex flex-col items-center justify-center min-w-0">
              <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500 leading-tight">
                Reg
              </span>
              <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums truncate max-w-full mt-0.5">
                {formatCurrency(todayStats.regularBillsToday)}
              </span>
            </div>

            <div className="py-2.5 px-1 flex flex-col items-center justify-center min-w-0 bg-naturals-50/80">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-naturals-800 leading-tight">
                Total
              </span>
              <span className="text-xs font-mono font-bold text-naturals-900 tabular-nums truncate max-w-full mt-0.5">
                {formatCurrency(todayStats.totalSaleToday)}
              </span>
            </div>
          </button>
        </footer>
      )}

      {/* Mobile Today's Summary Bottom Sheet */}
      {isTodaySummaryOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-today-summary-title"
          onClick={() => setIsTodaySummaryOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2
                  id="mobile-today-summary-title"
                  className="font-display text-base font-semibold text-slate-900"
                >
                  Today&apos;s Summary
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {session.branch} · {formatDateShort(`${todayYmd}T12:00:00`)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTodaySummaryOpen(false)}
                aria-label="Close today's summary"
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-px bg-slate-200">
              <div className="bg-white p-4 flex flex-col justify-between gap-1">
                <span className="text-xs font-medium text-slate-500">
                  Total Package Value
                </span>
                <span className="font-display text-xl font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(todayStats.totalPackageValueToday)}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {todayStats.newPackagesCount}{' '}
                  {todayStats.newPackagesCount === 1 ? 'package' : 'packages'} sold
                </span>
              </div>

              <div className="bg-white p-4 flex flex-col justify-between gap-1">
                <span className="text-xs font-medium text-slate-500">
                  Total Service Value
                </span>
                <span className="font-display text-xl font-semibold text-naturals-700 tabular-nums">
                  {formatCurrency(todayStats.totalServiceValueToday)}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {todayStats.serviceEntriesCount}{' '}
                  {todayStats.serviceEntriesCount === 1 ? 'visit' : 'visits'}
                </span>
              </div>

              <div className="bg-white p-4 flex flex-col justify-between gap-1">
                <span className="text-xs font-medium text-slate-500">
                  Regular Bills Today
                </span>
                <span className="font-display text-xl font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(todayStats.regularBillsToday)}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {todayStats.regularBillsCount}{' '}
                  {todayStats.regularBillsCount === 1 ? 'bill' : 'bills'} issued
                </span>
              </div>

              <div className="bg-naturals-50/80 p-4 flex flex-col justify-between gap-1">
                <span className="text-xs font-semibold text-naturals-800">
                  Total Sale Today
                </span>
                <span className="font-display text-xl font-semibold text-naturals-900 tabular-nums">
                  {formatCurrency(todayStats.totalSaleToday)}
                </span>
                <span className="text-[11px] text-naturals-700">
                  Packages + Regular
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
