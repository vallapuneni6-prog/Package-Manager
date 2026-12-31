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
  buildPackageServiceInvoicePreview,
  comparePackageInvoiceRowsNewestFirst,
  compareRegularInvoicesNewestFirst,
  compareSoldPackagesNewestFirst,
  formatCurrency,
  formatDateShort,
  formatPackagePayGetLabel,
  formatTimeShort,
  getServiceEntrySortTimestampMs,
  getSoldPackageServicesUsed,
  getSoldPackageSortTimestampMs,
  getTodayDateInputValue,
  isInitialPackageService,
  normalizeMobile,
  PackageInvoiceRow,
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
  const [packagesPeriodFilter, setPackagesPeriodFilter] = useState<'today' | 'month'>(
    'today'
  );

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isRegularBillModalOpen, setIsRegularBillModalOpen] = useState(false);
  const [viewingRegularInvoice, setViewingRegularInvoice] = useState<
    (ThermalInvoiceData & { savedAt?: string; recordedBy?: string }) | null
  >(null);
  const [historyPackage, setHistoryPackage] = useState<SoldPackage | null>(null);
  const [mobileDetailRow, setMobileDetailRow] = useState<PackageInvoiceRow | null>(null);
  const [mobileDetailRegularBill, setMobileDetailRegularBill] =
    useState<RegularInvoice | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [todayYmd, setTodayYmd] = useState<string>(() => getTodayDateInputValue());
  const [hydratedServices, setHydratedServices] = useState<
    Record<string, { sig: string; items: SoldServiceItem[] }>
  >({});
  const [hydratingCount, setHydratingCount] = useState(0);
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

  const currentMonthPrefix = todayYmd.slice(0, 7);
  const shouldHydrateMonth =
    activeTab !== 'dashboard' && packagesPeriodFilter === 'month';

  useEffect(() => {
    const rangeStart = shouldHydrateMonth ? `${currentMonthPrefix}-01` : todayYmd;
    const rangeEnd = shouldHydrateMonth ? `${currentMonthPrefix}-31` : todayYmd;

    const toFetch = db.soldPackages.filter((pkg) => {
      if (pkg.services.length > 0) return false;
      if (pkg.servicesCount <= 0 && pkg.servicesUsedTotal <= 0) return false;
      const assignedYmd = parseDateToYmd(pkg.assignedAt);
      const updatedYmd = pkg.updatedAt ? parseDateToYmd(pkg.updatedAt) : null;
      const assignedInRange = shouldHydrateMonth
        ? Boolean(assignedYmd && assignedYmd.startsWith(currentMonthPrefix))
        : assignedYmd === todayYmd;
      const updatedInRange = shouldHydrateMonth
        ? Boolean(updatedYmd && updatedYmd.startsWith(currentMonthPrefix))
        : updatedYmd === todayYmd;
      const spansRange =
        pkg.servicesCount > 1 &&
        Boolean(assignedYmd && updatedYmd && assignedYmd <= rangeEnd && updatedYmd >= rangeStart);
      if (!assignedInRange && !updatedInRange && !spansRange) return false;
      const sig = `${pkg.servicesCount}:${pkg.servicesUsedTotal}:${pkg.updatedAt || ''}`;
      if (hydratedSigsRef.current[pkg.id] === sig) return false;
      if (inFlightSigsRef.current[pkg.id] === sig) return false;
      return true;
    });

    if (toFetch.length === 0) return;

    setHydratingCount((c) => c + toFetch.length);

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
          console.error('Failed to load service items for package:', pkg.id, err);
        })
        .finally(() => {
          setHydratingCount((c) => Math.max(0, c - 1));
        });
    });
  }, [db.soldPackages, todayYmd, currentMonthPrefix, shouldHydrateMonth]);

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
              if (!isInitialPackageService(srv)) {
                serviceEntriesCount += 1;
              }
            }
          }
        }
      } else if (assignedToday && Number(pkg.servicesUsedTotal) > 0) {
        // Fallback so initial services redeemed on packages sold today count in value immediately,
        // without double-counting an invoice already counted in new packages.
        totalServiceValueToday += Number(pkg.servicesUsedTotal) || 0;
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

  const monthStats = useMemo(() => {
    let totalPackageValue = 0;
    let newPackagesCount = 0;
    let totalServiceValue = 0;
    let serviceEntriesCount = 0;

    for (const pkg of db.soldPackages) {
      const assignedYmd = parseDateToYmd(pkg.assignedAt);
      const assignedThisMonth = Boolean(
        assignedYmd && assignedYmd.startsWith(currentMonthPrefix)
      );
      if (assignedThisMonth) {
        totalPackageValue += Number(pkg.packageValue) || 0;
        newPackagesCount += 1;
      }

      const items =
        pkg.services.length > 0
          ? pkg.services
          : hydratedServices[pkg.id]?.items ?? [];

      if (items.length > 0) {
        for (const srv of items) {
          const srvDate = parseDateToYmd(srv.date || srv.createdAt || pkg.assignedAt);
          if (srvDate && srvDate.startsWith(currentMonthPrefix)) {
            const amount = Number(srv.priceInclGst) || 0;
            if (amount > 0) {
              totalServiceValue += amount;
              if (!isInitialPackageService(srv)) {
                serviceEntriesCount += 1;
              }
            }
          }
        }
      } else if (assignedThisMonth && Number(pkg.servicesUsedTotal) > 0) {
        // Fallback before subcollection loads: include value, skip invoice count
        // because initial services on newly assigned packages are already in PKG count.
        totalServiceValue += Number(pkg.servicesUsedTotal) || 0;
      }
    }

    let regularBillsTotal = 0;
    let regularBillsCount = 0;
    for (const inv of db.regularInvoices) {
      const invDate = parseDateToYmd(inv.date || inv.createdAt);
      if (invDate && invDate.startsWith(currentMonthPrefix)) {
        regularBillsTotal += Number(inv.serviceValue) || 0;
        regularBillsCount += 1;
      }
    }

    return {
      totalPackageValue,
      newPackagesCount,
      totalServiceValue,
      serviceEntriesCount,
      regularBillsTotal,
      regularBillsCount,
      totalSale: totalPackageValue + regularBillsTotal,
    };
  }, [db.soldPackages, db.regularInvoices, currentMonthPrefix, hydratedServices]);

  const isFooterMonthView =
    activeTab !== 'dashboard' && packagesPeriodFilter === 'month';

  const footerStats = isFooterMonthView
    ? monthStats
    : {
        totalPackageValue: todayStats.totalPackageValueToday,
        newPackagesCount: todayStats.newPackagesCount,
        totalServiceValue: todayStats.totalServiceValueToday,
        serviceEntriesCount: todayStats.serviceEntriesCount,
        regularBillsTotal: todayStats.regularBillsToday,
        regularBillsCount: todayStats.regularBillsCount,
        totalSale: todayStats.totalSaleToday,
      };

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
    return [...matches].sort(compareSoldPackagesNewestFirst);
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

  const currentMonthLabel = useMemo(() => {
    const [yr, mo] = currentMonthPrefix.split('-').map(Number);
    if (!yr || !mo) return 'Current Month';
    const d = new Date(yr, mo - 1, 1);
    return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }, [currentMonthPrefix]);

  const currentMonthPackageInvoiceRows = useMemo(() => {
    const rows: PackageInvoiceRow[] = [];

    for (const pkg of db.soldPackages) {
      const assignedYmd = parseDateToYmd(pkg.assignedAt) || '';
      if (assignedYmd && assignedYmd.startsWith(currentMonthPrefix)) {
        rows.push({
          rowId: `pkg:${pkg.id}`,
          kind: 'new',
          pkg,
          dateYmd: assignedYmd,
          sortTimeMs: getSoldPackageSortTimestampMs(pkg),
          timeDisplayIso: pkg.assignedAt,
          amount: Number(pkg.packageValue) || 0,
          receiptNo: pkg.receiptNo,
        });
      }

      const items =
        pkg.services.length > 0
          ? pkg.services
          : hydratedServices[pkg.id]?.items ?? [];

      if (items.length > 0) {
        for (const srv of items) {
          const amount = Number(srv.priceInclGst) || 0;
          if (amount <= 0) continue;
          if (isInitialPackageService(srv)) continue;
          const srvYmd = parseDateToYmd(srv.date || srv.createdAt || pkg.assignedAt) || '';
          if (srvYmd && srvYmd.startsWith(currentMonthPrefix)) {
            rows.push({
              rowId: `srv:${pkg.id}:${srv.id}`,
              kind: 'used',
              pkg,
              service: srv,
              allServices: items,
              dateYmd: srvYmd,
              sortTimeMs: getServiceEntrySortTimestampMs(srv, srvYmd),
              timeDisplayIso: srv.createdAt || srv.invoice?.savedAt,
              amount,
              receiptNo: pkg.receiptNo,
            });
          }
        }
      }
    }

    return rows.sort(comparePackageInvoiceRowsNewestFirst);
  }, [db.soldPackages, currentMonthPrefix, hydratedServices]);

  const todayPackageInvoiceRows = useMemo(
    () => currentMonthPackageInvoiceRows.filter((row) => row.dateYmd === todayYmd),
    [currentMonthPackageInvoiceRows, todayYmd]
  );

  const visiblePackageRows =
    packagesPeriodFilter === 'today'
      ? todayPackageInvoiceRows
      : currentMonthPackageInvoiceRows;

  const visiblePackageBreakdown = useMemo(() => {
    let newCount = 0;
    let newTotal = 0;
    let usedCount = 0;
    let usedTotal = 0;
    for (const row of visiblePackageRows) {
      if (row.kind === 'new') {
        newCount += 1;
        newTotal += row.amount;
      } else {
        usedCount += 1;
        usedTotal += row.amount;
      }
    }
    return { newCount, newTotal, usedCount, usedTotal };
  }, [visiblePackageRows]);

  const openUsedServiceInvoice = (row: PackageInvoiceRow) => {
    if (!row.service) return;
    const branchDetails: SalonBranch | undefined = managerBranchesForHistory.find(
      (b) => b.id === row.pkg.branchId
    ) ?? managerBranchesForHistory[0];
    setViewingRegularInvoice(
      buildPackageServiceInvoicePreview(
        row.pkg,
        row.service,
        row.allServices ?? [],
        branchDetails,
        row.service.createdByName || row.pkg.createdByName
      )
    );
  };

  const currentMonthRegularBills = useMemo(() => {
    return db.regularInvoices
      .filter((inv) => {
        const ymd = parseDateToYmd(inv.date || inv.createdAt);
        return Boolean(ymd && ymd.startsWith(currentMonthPrefix));
      })
      .sort(compareRegularInvoicesNewestFirst);
  }, [db.regularInvoices, currentMonthPrefix]);

  const todayRegularBills = useMemo(
    () =>
      currentMonthRegularBills.filter(
        (inv) => parseDateToYmd(inv.date || inv.createdAt) === todayYmd
      ),
    [currentMonthRegularBills, todayYmd]
  );

  const visibleRegularBills =
    packagesPeriodFilter === 'today' ? todayRegularBills : currentMonthRegularBills;

  const visibleRegularTotal = useMemo(
    () =>
      visibleRegularBills.reduce(
        (acc, inv) => acc + (Number(inv.serviceValue) || 0),
        0
      ),
    [visibleRegularBills]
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
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#f6f4ec] flex print:bg-white">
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
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-md overflow-hidden bg-[#335c67] shrink-0">
                <img
                  src="/assets/aistudio/image_f62719ea_0c369de1.png"
                  alt="Salon Package Manager"
                  className="w-full h-full object-contain scale-[1.32]"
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
                  className={`min-w-0 flex items-center justify-center gap-1 sm:gap-1.5 py-2.5 px-1 sm:px-2 text-[11px] sm:text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-[#e09f3e] text-[#335c67] bg-[#fff3b0]/45'
                      : 'border-transparent text-[#5d6b70] hover:text-[#335c67]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Desktop Top Bar */}
        <header className="hidden lg:flex h-16 bg-naturals-950 border-b border-naturals-900 px-8 items-center justify-between gap-4 sticky top-0 z-30 print:hidden">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-naturals-200 whitespace-nowrap">Manager Dashboard</span>
            <span className="text-naturals-400" aria-hidden="true">
              /
            </span>
            <h1 className="font-display font-semibold text-white truncate">
              {activeTab === 'dashboard'
                ? 'Dashboard'
                : activeTab === 'packages'
                ? 'Packages'
                : 'Regular Bills'}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-naturals-200 whitespace-nowrap">
              {session.branch}
            </span>
          </div>
        </header>

        {activeTab === 'packages' ? (
          <main className="flex-1 min-w-0 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-24 lg:py-6 print:hidden">
            <section
              aria-label="Current month packages reference table"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 bg-slate-50">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Packages ·{' '}
                    {packagesPeriodFilter === 'today'
                      ? `Today (${formatDateShort(`${todayYmd}T12:00:00`)})`
                      : currentMonthLabel}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {visiblePackageRows.length}{' '}
                    {visiblePackageRows.length === 1 ? 'invoice' : 'invoices'} · New(
                    {visiblePackageBreakdown.newCount}):{' '}
                    {formatCurrency(visiblePackageBreakdown.newTotal)} · Used(
                    {visiblePackageBreakdown.usedCount}):{' '}
                    {formatCurrency(visiblePackageBreakdown.usedTotal)}
                    {hydratingCount > 0 ? ' · Syncing…' : ''}
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Filter packages list period"
                  className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center p-0.5 bg-slate-200/70 border border-slate-200 rounded-lg text-xs"
                >
                  {(
                    [
                      { id: 'today', label: `Today (${todayPackageInvoiceRows.length})` },
                      {
                        id: 'month',
                        label: `This Month (${currentMonthPackageInvoiceRows.length})`,
                      },
                    ] as const
                  ).map((opt) => {
                    const isSelected = packagesPeriodFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPackagesPeriodFilter(opt.id)}
                        aria-pressed={isSelected}
                        className={`px-2 sm:px-2.5 py-1.5 font-medium rounded-md transition-colors whitespace-nowrap text-center cursor-pointer tabular-nums ${
                          isSelected
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {visiblePackageRows.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <p className="text-sm font-medium text-slate-900">
                    {packagesPeriodFilter === 'today'
                      ? 'No package invoices today yet'
                      : `No package invoices for ${currentMonthLabel} yet`}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {packagesPeriodFilter === 'today'
                      ? 'New package assignments and used package redemptions from today will appear here.'
                      : 'New package assignments and used package redemptions from this month will appear here.'}
                  </p>
                  {packagesPeriodFilter === 'today' &&
                    currentMonthPackageInvoiceRows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPackagesPeriodFilter('month')}
                        className="mt-4 inline-flex items-center px-3.5 py-2 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors cursor-pointer"
                      >
                        View This Month ({currentMonthPackageInvoiceRows.length})
                      </button>
                    )}
                </div>
              ) : (
                <>
                  {/* Mobile Compact Table: Customer Name (+ New/Used badge) + Clickable Mobile No */}
                  <div className="lg:hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-2.5 px-4">Customer / Type</th>
                          <th className="py-2.5 px-4 text-right whitespace-nowrap">
                            Mobile No
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {visiblePackageRows.map((row) => {
                          const timeText = formatTimeShort(row.timeDisplayIso);
                          return (
                            <tr key={row.rowId} className="hover:bg-slate-50/90 transition-colors">
                              <td className="py-3 px-4">
                                <span className="font-medium text-slate-900 break-words block">
                                  {row.pkg.customerName}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none border ${
                                      row.kind === 'new'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-amber-50 text-amber-800 border-amber-200'
                                    }`}
                                  >
                                    {row.kind === 'new' ? 'New' : 'Used'}
                                  </span>
                                  <span className="font-mono text-[11px] tabular-nums text-slate-600">
                                    {formatCurrency(row.amount)}
                                  </span>
                                  {timeText && (
                                    <span className="text-[10.5px] text-slate-400 tabular-nums">
                                      · {timeText}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap align-top">
                                <button
                                  type="button"
                                  onClick={() => setMobileDetailRow(row)}
                                  aria-label={`View details for ${row.pkg.customerName} (${row.pkg.customerMobileNo})`}
                                  className="font-mono text-xs font-semibold tabular-nums text-naturals-700 underline underline-offset-2 decoration-naturals-300 hover:text-naturals-900 cursor-pointer"
                                >
                                  {row.pkg.customerMobileNo}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Desktop Full Table */}
                  <div className="hidden lg:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-3 px-5 whitespace-nowrap">Date &amp; Time</th>
                          <th className="py-3 px-5 whitespace-nowrap">Receipt No</th>
                          <th className="py-3 px-5 whitespace-nowrap">Type</th>
                          <th className="py-3 px-5 whitespace-nowrap">Customer</th>
                          <th className="py-3 px-5 whitespace-nowrap">Package / Details</th>
                          <th className="py-3 px-5 text-right whitespace-nowrap">Amount</th>
                          <th className="py-3 px-5 text-right whitespace-nowrap">Balance</th>
                          <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {visiblePackageRows.map((row) => {
                          const { pkg } = row;
                          const used = getSoldPackageServicesUsed(pkg);
                          const balance = pkg.serviceValue - used;
                          const isActive = pkg.serviceValue > 0 && balance > 0;
                          const timeText = formatTimeShort(row.timeDisplayIso);
                          return (
                            <tr key={row.rowId} className="hover:bg-slate-50/90 transition-colors">
                              <td className="py-3.5 px-5 whitespace-nowrap">
                                <span className="font-mono text-xs tabular-nums text-slate-700 block">
                                  {formatDateShort(`${row.dateYmd}T12:00:00`)}
                                </span>
                                {timeText && (
                                  <span className="text-[11px] text-slate-400 tabular-nums">
                                    {timeText}
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                                {pkg.receiptNo}
                              </td>
                              <td className="py-3.5 px-5 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                    row.kind === 'new'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {row.kind === 'new' ? 'New Package' : 'Used'}
                                </span>
                              </td>
                              <td className="py-3.5 px-5 whitespace-nowrap">
                                <span className="font-medium text-slate-900 block">
                                  {pkg.customerName}
                                </span>
                                <span className="text-xs font-mono tabular-nums text-slate-500">
                                  {pkg.customerMobileNo}
                                </span>
                              </td>
                              <td className="py-3.5 px-5 whitespace-nowrap">
                                <span className="text-slate-800 tabular-nums block">
                                  {formatPackagePayGetLabel(pkg.packageValue, pkg.serviceValue)}
                                </span>
                                {row.kind === 'used' && row.service?.serviceName && (
                                  <span className="text-[11px] text-slate-500">
                                    {row.service.serviceName}
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                <span
                                  className={
                                    row.kind === 'new' ? 'text-slate-900' : 'text-amber-800'
                                  }
                                >
                                  {formatCurrency(row.amount)}
                                </span>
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
                                <span
                                  className={`block text-[10.5px] font-medium ${
                                    isActive ? 'text-emerald-700' : 'text-slate-500'
                                  }`}
                                >
                                  {isActive ? 'Active' : 'Closed'}
                                </span>
                              </td>
                              <td className="py-3.5 px-5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {row.kind === 'used' && row.service && (
                                    <button
                                      type="button"
                                      onClick={() => openUsedServiceInvoice(row)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                    >
                                      <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
                                      Invoice
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setHistoryPackage(pkg)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                                    History
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </main>
        ) : activeTab === 'regular-bills' ? (
          <main className="flex-1 min-w-0 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-24 lg:py-6 print:hidden">
            <section
              aria-label="Current month regular bills reference table"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 bg-slate-50">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Regular Bills ·{' '}
                    {packagesPeriodFilter === 'today'
                      ? `Today (${formatDateShort(`${todayYmd}T12:00:00`)})`
                      : currentMonthLabel}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Separate from packages · {visibleRegularBills.length}{' '}
                    {visibleRegularBills.length === 1 ? 'bill' : 'bills'} ·{' '}
                    {formatCurrency(visibleRegularTotal)} total
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Filter regular bills list period"
                  className="w-full sm:w-auto grid grid-cols-2 sm:inline-flex items-center p-0.5 bg-slate-200/70 border border-slate-200 rounded-lg text-xs"
                >
                  {(
                    [
                      { id: 'today', label: `Today (${todayRegularBills.length})` },
                      {
                        id: 'month',
                        label: `This Month (${currentMonthRegularBills.length})`,
                      },
                    ] as const
                  ).map((opt) => {
                    const isSelected = packagesPeriodFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPackagesPeriodFilter(opt.id)}
                        aria-pressed={isSelected}
                        className={`px-2 sm:px-2.5 py-1.5 font-medium rounded-md transition-colors whitespace-nowrap text-center cursor-pointer tabular-nums ${
                          isSelected
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {visibleRegularBills.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <p className="text-sm font-medium text-slate-900">
                    {packagesPeriodFilter === 'today'
                      ? 'No regular bills created today yet'
                      : `No regular bills for ${currentMonthLabel} yet`}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {packagesPeriodFilter === 'today'
                      ? 'Regular service bills created today will appear here for reference.'
                      : 'Regular service bills created this month will appear here for reference.'}
                  </p>
                  {packagesPeriodFilter === 'today' &&
                    currentMonthRegularBills.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPackagesPeriodFilter('month')}
                        className="mt-4 inline-flex items-center px-3.5 py-2 text-xs font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors cursor-pointer"
                      >
                        View This Month ({currentMonthRegularBills.length})
                      </button>
                    )}
                </div>
              ) : (
                <>
                  {/* Mobile Compact Table: Customer Name + Clickable Mobile No */}
                  <div className="lg:hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-white border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-2.5 px-4">Customer Name</th>
                          <th className="py-2.5 px-4 text-right whitespace-nowrap">
                            Mobile No
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {visibleRegularBills.map((inv) => (
                          <tr key={inv.id} className="hover:bg-slate-50/90 transition-colors">
                            <td className="py-3 px-4 font-medium text-slate-900 break-words">
                              {inv.customerName}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setMobileDetailRegularBill(inv)}
                                aria-label={`View bill details for ${inv.customerName} (${inv.customerMobileNo})`}
                                className="font-mono text-xs font-semibold tabular-nums text-naturals-700 underline underline-offset-2 decoration-naturals-300 hover:text-naturals-900 cursor-pointer"
                              >
                                {inv.customerMobileNo}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Desktop Full Table */}
                  <div className="hidden lg:block overflow-x-auto">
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
                      {visibleRegularBills.map((inv) => (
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
                </>
              )}
            </section>
          </main>
        ) : (
          /* Main Focused Desk Workspace */
          <main className="flex-1 min-w-0 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-24 lg:py-10 print:py-0 print:px-0">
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
                {todayStats.serviceEntriesCount} existing{' '}
                {todayStats.serviceEntriesCount === 1 ? 'redemption' : 'redemptions'}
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
            <div className="mt-4 w-full max-w-[340px] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 print:hidden">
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
                  className="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Share via WhatsApp
                </a>
              ) : (
                <a
                  href={buildWhatsAppChatUrl(invoiceSnapshot.customerMobileNo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleShareWhatsApp}
                  className="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Share via WhatsApp
                </a>
              )}

              <button
                type="button"
                onClick={handleReturnToSearchHome}
                className="px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
              <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
                <div className="min-w-0">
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
              <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50">
                <div className="min-w-0">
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
            <div className="p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5 border-b border-slate-200">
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
            <form onSubmit={handleUpdateSubmit} className="p-4 sm:p-6 space-y-5">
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
            className="mt-6 bg-white border border-slate-200 rounded-xl p-5 sm:p-8 text-center print:hidden"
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
          aria-label={
            isFooterMonthView
              ? `${currentMonthLabel} totals footer bar`
              : "Today's totals footer bar"
          }
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-[0_-2px_10px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)] print:hidden"
        >
          <button
            type="button"
            onClick={() => setIsTodaySummaryOpen(true)}
            aria-label={
              isFooterMonthView
                ? `View full ${currentMonthLabel} summary`
                : "View full today's summary"
            }
            className="w-full grid grid-cols-4 divide-x divide-slate-200 text-center cursor-pointer active:bg-slate-50 transition-colors"
          >
            <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
              <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-slate-500 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                PKG({footerStats.newPackagesCount})
              </span>
              <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums truncate max-w-full mt-0.5">
                {formatCurrency(footerStats.totalPackageValue)}
              </span>
            </div>

            <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
              <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-slate-500 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                USED({footerStats.serviceEntriesCount})
              </span>
              <span className="text-xs font-mono font-semibold text-naturals-700 tabular-nums truncate max-w-full mt-0.5">
                {formatCurrency(footerStats.totalServiceValue)}
              </span>
            </div>

            <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0">
              <span className="text-[9.5px] sm:text-[10px] font-medium uppercase tracking-tight sm:tracking-wide text-slate-500 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                REG({footerStats.regularBillsCount})
              </span>
              <span className="text-xs font-mono font-semibold text-slate-900 tabular-nums truncate max-w-full mt-0.5">
                {formatCurrency(footerStats.regularBillsTotal)}
              </span>
            </div>

            <div className="py-2.5 px-0.5 sm:px-1 flex flex-col items-center justify-center min-w-0 bg-naturals-50/80">
              <span className="text-[9.5px] sm:text-[10px] font-semibold uppercase tracking-tight sm:tracking-wide text-naturals-800 leading-tight whitespace-nowrap truncate max-w-full tabular-nums">
                TOTAL(
                {footerStats.newPackagesCount +
                  footerStats.serviceEntriesCount +
                  footerStats.regularBillsCount}
                )
              </span>
              <span className="text-xs font-mono font-bold text-naturals-900 tabular-nums truncate max-w-full mt-0.5">
                {formatCurrency(footerStats.totalSale)}
              </span>
            </div>
          </button>
        </footer>
      )}

      {/* Mobile Summary Bottom Sheet */}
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
                  {isFooterMonthView
                    ? `${currentMonthLabel} Summary`
                    : "Today's Summary"}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {session.branch} ·{' '}
                  {isFooterMonthView
                    ? currentMonthLabel
                    : formatDateShort(`${todayYmd}T12:00:00`)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTodaySummaryOpen(false)}
                aria-label={
                  isFooterMonthView
                    ? `Close ${currentMonthLabel} summary`
                    : "Close today's summary"
                }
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
                  {formatCurrency(footerStats.totalPackageValue)}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {footerStats.newPackagesCount}{' '}
                  {footerStats.newPackagesCount === 1 ? 'package' : 'packages'} sold
                </span>
              </div>

              <div className="bg-white p-4 flex flex-col justify-between gap-1">
                <span className="text-xs font-medium text-slate-500">
                  Total Service Value
                </span>
                <span className="font-display text-xl font-semibold text-naturals-700 tabular-nums">
                  {formatCurrency(footerStats.totalServiceValue)}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {footerStats.serviceEntriesCount} existing{' '}
                  {footerStats.serviceEntriesCount === 1 ? 'redemption' : 'redemptions'}
                </span>
              </div>

              <div className="bg-white p-4 flex flex-col justify-between gap-1">
                <span className="text-xs font-medium text-slate-500">
                  {isFooterMonthView ? 'Regular Bills' : 'Regular Bills Today'}
                </span>
                <span className="font-display text-xl font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(footerStats.regularBillsTotal)}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {footerStats.regularBillsCount}{' '}
                  {footerStats.regularBillsCount === 1 ? 'bill' : 'bills'} issued
                </span>
              </div>

              <div className="bg-naturals-50/80 p-4 flex flex-col justify-between gap-1">
                <span className="text-xs font-semibold text-naturals-800">
                  {isFooterMonthView ? 'Total Sale' : 'Total Sale Today'}
                </span>
                <span className="font-display text-xl font-semibold text-naturals-900 tabular-nums">
                  {formatCurrency(footerStats.totalSale)}
                </span>
                <span className="text-[11px] text-naturals-700 tabular-nums">
                  {footerStats.newPackagesCount +
                    footerStats.serviceEntriesCount +
                    footerStats.regularBillsCount}{' '}
                  invoices ({footerStats.newPackagesCount} pkg +{' '}
                  {footerStats.serviceEntriesCount} used + {footerStats.regularBillsCount}{' '}
                  reg)
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Package / Used Invoice Details Popup */}
      {mobileDetailRow && (() => {
        const row = mobileDetailRow;
        const { pkg } = row;
        const used = getSoldPackageServicesUsed(pkg);
        const balance = pkg.serviceValue - used;
        const isActive = pkg.serviceValue > 0 && balance > 0;
        const timeText = formatTimeShort(row.timeDisplayIso);
        return (
          <div
            className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50 print:hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mgr-mobile-pkg-detail-title"
            onClick={() => setMobileDetailRow(null)}
          >
            <div
              className="w-full bg-white rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2
                      id="mgr-mobile-pkg-detail-title"
                      className="font-display text-base font-semibold text-slate-900 truncate"
                    >
                      {pkg.customerName}
                    </h2>
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                        row.kind === 'new'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {row.kind === 'new' ? 'New' : 'Used'}
                    </span>
                  </div>
                  <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    {pkg.customerMobileNo}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDetailRow(null)}
                  aria-label="Close package details"
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Date &amp; Time
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-900">
                      {formatDateShort(`${row.dateYmd}T12:00:00`)}
                      {timeText ? ` · ${timeText}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Receipt No
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-900">
                      {pkg.receiptNo}
                    </span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Package
                    </span>
                    <span className="text-sm font-medium text-slate-900 tabular-nums">
                      {formatPackagePayGetLabel(pkg.packageValue, pkg.serviceValue)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      {row.kind === 'new' ? 'Package Amount' : 'Service Used'}
                    </span>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        row.kind === 'new' ? 'text-slate-900' : 'text-amber-800'
                      }`}
                    >
                      {formatCurrency(row.amount)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Balance
                    </span>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        isActive
                          ? 'text-naturals-700'
                          : balance === 0
                          ? 'text-slate-600'
                          : 'text-amber-700'
                      }`}
                    >
                      {formatCurrency(balance)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Total Used
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-800">
                      {formatCurrency(used)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Status
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        isActive ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {isActive ? 'Active' : 'Closed'}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex gap-2">
                  {row.kind === 'used' && row.service && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileDetailRow(null);
                        openUsedServiceInvoice(row);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-naturals-700 bg-white hover:bg-naturals-50 border border-naturals-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <ReceiptText className="w-4 h-4" aria-hidden="true" />
                      Invoice
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDetailRow(null);
                      setHistoryPackage(pkg);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors cursor-pointer"
                  >
                    <History className="w-4 h-4" aria-hidden="true" />
                    History
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Mobile Regular Bill Details Popup */}
      {mobileDetailRegularBill && (() => {
        const inv = mobileDetailRegularBill;
        return (
          <div
            className="lg:hidden fixed inset-0 z-50 flex items-end bg-slate-950/50 print:hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mgr-mobile-reg-detail-title"
            onClick={() => setMobileDetailRegularBill(null)}
          >
            <div
              className="w-full bg-white rounded-t-2xl shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2
                    id="mgr-mobile-reg-detail-title"
                    className="font-display text-base font-semibold text-slate-900 truncate"
                  >
                    {inv.customerName}
                  </h2>
                  <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    {inv.customerMobileNo}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDetailRegularBill(null)}
                  aria-label="Close bill details"
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Date
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-900">
                      {formatDateShort(`${inv.date}T12:00:00`)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Bill No
                    </span>
                    <span className="font-mono text-xs font-medium text-slate-900">
                      {inv.receiptNo}
                    </span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      Service Value (incl. GST)
                    </span>
                    <span className="font-mono text-lg font-semibold tabular-nums text-slate-900">
                      {formatCurrency(inv.serviceValue)}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDetailRegularBill(null);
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
                      });
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-naturals-700 hover:bg-naturals-800 rounded-lg transition-colors cursor-pointer"
                  >
                    <ReceiptText className="w-4 h-4" aria-hidden="true" />
                    View Invoice
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
