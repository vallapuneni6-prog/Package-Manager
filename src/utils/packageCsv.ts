import {
  formatDateShort,
  getSoldPackageServicesUsed,
  getTodayDateInputValue,
  ImportedPackageInput,
  normalizeMobile,
  parseDateToYmd,
  sumServicesTotal,
} from '../data/salonStore';
import { SoldPackage, SoldServiceItem } from '../types/salon';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c !== '')) {
    rows.push(row);
  }

  return rows;
}

function parseNumericValue(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parsePayGetFromLabel(label: string): { pay: number | null; get: number | null } {
  if (!label) return { pay: null, get: null };
  const match = /pay\s*₹?\s*([\d,.]+)\s*(?:get|worth|for)?\s*₹?\s*(-?[\d,.]+)/i.exec(label);
  if (match) {
    const pay = parseNumericValue(match[1]);
    const get = parseNumericValue(match[2]);
    return { pay, get };
  }
  const nums = label.match(/-?[\d,.]+/g);
  if (nums && nums.length >= 2) {
    return {
      pay: parseNumericValue(nums[0]),
      get: parseNumericValue(nums[1]),
    };
  }
  return { pay: null, get: null };
}

function serializeServiceHistory(services: SoldServiceItem[], fallbackIso: string): string {
  if (!services.length) return '';
  return services
    .map((srv) => {
      const dateStr = srv.date ? formatDateShort(srv.date) : formatDateShort(fallbackIso);
      const safeName = srv.serviceName.replace(/[|;]/g, ' ').trim();
      return `${dateStr} | ${safeName} | ${srv.priceInclGst}`;
    })
    .join('; ');
}

function parseServiceHistory(
  raw: string,
  fallbackYmd: string,
  seedId: string
): SoldServiceItem[] {
  if (!raw.trim()) return [];
  const entries = raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const items: SoldServiceItem[] = [];
  entries.forEach((entry, idx) => {
    const parts = entry.split('|').map((p) => p.trim());
    if (parts.length >= 3) {
      const parsedYmd = parseDateToYmd(parts[0]) ?? fallbackYmd;
      const amount = parseNumericValue(parts[2]);
      if (amount !== null && amount >= 0) {
        items.push({
          id: `${seedId}-h-${idx}`,
          serviceName: parts[1] || 'Service Visit',
          priceInclGst: amount,
          date: parsedYmd,
        });
      }
    }
  });
  return items;
}

export function exportPackagesToCsv(soldPackages: SoldPackage[], filenameSuffix = ''): void {
  const headers = [
    'Receipt No',
    'Branch',
    'Customer Name',
    'Mobile No',
    'Package Name',
    'Package Value',
    'Service Value',
    'Services Used',
    'Balance Service Value',
    'Status',
    'Date',
    'Entered By',
    'Last Edited By',
    'Service History',
  ];

  const sorted = [...soldPackages].sort((a, b) => {
    const ta = new Date(a.assignedAt).getTime() || 0;
    const tb = new Date(b.assignedAt).getTime() || 0;
    return tb - ta;
  });

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const item of sorted) {
    const used = getSoldPackageServicesUsed(item);
    const balance = item.serviceValue - used;
    const status = balance <= 0 || item.serviceValue <= 0 ? 'Closed' : 'Active';
    const packageLabel = `Pay ${Math.round(item.packageValue)} Get ${Math.round(item.serviceValue)}`;

    const row = [
      item.receiptNo,
      item.branchName || item.branchId || '',
      item.customerName,
      item.customerMobileNo,
      packageLabel,
      item.packageValue,
      item.serviceValue,
      used,
      balance,
      status,
      formatDateShort(item.assignedAt),
      item.createdByName || '',
      item.updatedByName || '',
      serializeServiceHistory(item.services, item.assignedAt),
    ];

    lines.push(row.map(escapeCsvCell).join(','));
  }

  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const todayFormatted = formatDateShort(getTodayDateInputValue());
  const cleanSuffix = filenameSuffix
    ? `_${filenameSuffix.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`
    : '';
  link.href = url;
  link.download = `naturals_packages${cleanSuffix}_${todayFormatted}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSamplePackagesCsv(): void {
  const headers = [
    'Receipt No',
    'Branch',
    'Customer Name',
    'Mobile No',
    'Package Name',
    'Package Value',
    'Service Value',
    'Services Used',
    'Balance Service Value',
    'Status',
    'Date',
  ];

  const sampleRows = [
    [
      'SLN-2001',
      'Naturals · Madinaguda',
      'Priya Nair',
      '9849012345',
      'Pay 10000 Get 13000',
      10000,
      13000,
      4500,
      8500,
      'Active',
      '14-12-26',
    ],
    [
      'SLN-2002',
      'Naturals · Madinaguda',
      'Deepak Verma',
      '9849054321',
      'Pay 5000 Get 6500',
      5000,
      6500,
      6500,
      0,
      'Closed',
      '22-11-26',
    ],
    [
      'SLN-2003',
      'Naturals · Madinaguda',
      'Lakshmi Rao',
      '9849098765',
      'Pay 5000 Get 0',
      5000,
      0,
      0,
      0,
      'Closed',
      '05-10-26',
    ],
  ];

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...sampleRows.map((r) => r.map(escapeCsvCell).join(',')),
  ];

  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'naturals_packages_sample_DD-MM-YY.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ParsedImportResult {
  items: ImportedPackageInput[];
  activeCount: number;
  closedCount: number;
  skippedReasons: string[];
}

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function pickField(rowMap: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = rowMap[normalizeHeaderKey(alias)];
    if (val !== undefined && val !== '') return val;
  }
  return '';
}

function buildImportedItem(
  rowMap: Record<string, string>,
  rowLabel: string,
  index: number
): { item?: ImportedPackageInput; isClosed?: boolean; error?: string } {
  const customerName = pickField(rowMap, ['Customer Name', 'Name', 'Client Name']);
  const rawMobile = pickField(rowMap, [
    'Mobile No',
    'Mobile',
    'Phone No',
    'Phone',
    'Customer Mobile',
    'Contact',
  ]);
  const cleanMobile = normalizeMobile(rawMobile);

  if (!customerName && cleanMobile.length < 10) {
    return { error: `${rowLabel}: Missing customer name and valid 10-digit mobile number.` };
  }
  if (cleanMobile.length < 10) {
    return { error: `${rowLabel} (${customerName}): Invalid 10-digit mobile number.` };
  }

  const receiptNo = pickField(rowMap, ['Receipt No', 'Bill No', 'Invoice No']);
  const branchName = pickField(rowMap, ['Branch', 'Salon Branch', 'Salon', 'Location', 'Outlet']);
  const packageNameRaw = pickField(rowMap, ['Package Name', 'Package', 'Plan']);
  const parsedFromLabel = parsePayGetFromLabel(packageNameRaw);

  const rawPay = parseNumericValue(
    pickField(rowMap, ['Package Value', 'Package Value (Pay)', 'Pay', 'Pay Amount', 'Amount Paid'])
  );
  const rawGet = parseNumericValue(
    pickField(rowMap, [
      'Service Value',
      'Total Service Value',
      'Total Service Value (Get)',
      'Get',
      'Get Amount',
    ])
  );
  const rawUsed = parseNumericValue(
    pickField(rowMap, ['Services Used', 'Service Value Used', 'Used', 'Amount Used'])
  );
  const rawBalance = parseNumericValue(
    pickField(rowMap, [
      'Balance Service Value',
      'Balance Services Value',
      'Balance',
      'Remaining Balance',
      'Remaining Service Value',
    ])
  );
  const statusRaw = pickField(rowMap, ['Status', 'Package Status']).toLowerCase();
  const dateRaw = pickField(rowMap, ['Date', 'Assigned Date', 'Created At']);
  const historyRaw = pickField(rowMap, ['Service History', 'History']);

  const packageValue = rawPay ?? parsedFromLabel.pay ?? 0;
  let serviceValue = rawGet ?? parsedFromLabel.get;

  if (serviceValue === null) {
    if (rawBalance !== null && rawUsed !== null) {
      serviceValue = rawBalance + rawUsed;
    } else if (rawBalance !== null) {
      serviceValue = rawBalance;
    } else {
      serviceValue = packageValue;
    }
  }

  const ymdDate = parseDateToYmd(dateRaw) ?? getTodayDateInputValue();
  const assignedAt = new Date(`${ymdDate}T12:00:00`).toISOString();

  // Treat service value <= 0 as closed package
  let normalizedServiceValue = serviceValue;
  let usedAmount = 0;

  if (normalizedServiceValue <= 0) {
    if (normalizedServiceValue < 0) {
      usedAmount = Math.abs(normalizedServiceValue);
      normalizedServiceValue = 0;
    } else {
      normalizedServiceValue = 0;
      usedAmount = rawUsed !== null && rawUsed > 0 ? rawUsed : 0;
    }
  } else if (rawBalance !== null) {
    usedAmount = Math.max(0, normalizedServiceValue - rawBalance);
  } else if (rawUsed !== null) {
    usedAmount = Math.max(0, rawUsed);
  } else if (statusRaw === 'closed') {
    usedAmount = normalizedServiceValue;
  }

  const isClosed =
    serviceValue <= 0 ||
    normalizedServiceValue - usedAmount <= 0 ||
    statusRaw === 'closed';

  if (isClosed && normalizedServiceValue - usedAmount > 0) {
    usedAmount = normalizedServiceValue;
  }

  const seedId = `imp-${Date.now()}-${index}`;
  let services = parseServiceHistory(historyRaw, ymdDate, seedId);
  const parsedHistorySum = sumServicesTotal(services);

  if (services.length === 0 || Math.abs(parsedHistorySum - usedAmount) > 0.01) {
    services =
      usedAmount > 0
        ? [
            {
              id: `${seedId}-summary`,
              serviceName: isClosed
                ? `Imported Closed Package Services (${formatDateShort(ymdDate)})`
                : `Imported Services Used (${formatDateShort(ymdDate)})`,
              priceInclGst: usedAmount,
              date: ymdDate,
            },
          ]
        : [];
  }

  return {
    item: {
      receiptNo: receiptNo || undefined,
      branchName: branchName || undefined,
      customerName: customerName || `Customer ${cleanMobile.slice(-4)}`,
      customerMobileNo: cleanMobile,
      packageValue: Math.max(0, packageValue),
      serviceValue: normalizedServiceValue,
      services,
      assignedAt,
    },
    isClosed,
  };
}

export function parsePackagesImportFile(
  content: string,
  fileName: string
): ParsedImportResult {
  const trimmed = content.trim();
  if (!trimmed) {
    return {
      items: [],
      activeCount: 0,
      closedCount: 0,
      skippedReasons: ['The selected file is empty.'],
    };
  }

  const items: ImportedPackageInput[] = [];
  const skippedReasons: string[] = [];
  let activeCount = 0;
  let closedCount = 0;

  const isJson =
    fileName.toLowerCase().endsWith('.json') ||
    trimmed.startsWith('[') ||
    trimmed.startsWith('{');

  if (isJson) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const records = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { soldPackages?: unknown[] }).soldPackages)
        ? (parsed as { soldPackages: unknown[] }).soldPackages
        : [];

      if (records.length === 0) {
        return {
          items: [],
          activeCount: 0,
          closedCount: 0,
          skippedReasons: ['No package records found in JSON file.'],
        };
      }

      records.forEach((rec, idx) => {
        if (!rec || typeof rec !== 'object') return;
        const obj = rec as Record<string, unknown>;
        const rowMap: Record<string, string> = {};
        for (const [k, v] of Object.entries(obj)) {
          if (v !== undefined && v !== null && typeof v !== 'object') {
            rowMap[normalizeHeaderKey(k)] = String(v);
          }
        }
        if (Array.isArray(obj.services)) {
          const totalUsed = obj.services.reduce((sum: number, s) => {
            if (s && typeof s === 'object' && 'priceInclGst' in s) {
              const val = Number((s as { priceInclGst: unknown }).priceInclGst);
              return sum + (Number.isFinite(val) ? val : 0);
            }
            return sum;
          }, 0);
          if (!rowMap[normalizeHeaderKey('Services Used')]) {
            rowMap[normalizeHeaderKey('Services Used')] = String(totalUsed);
          }
        }
        if (obj.customerMobileNo && !rowMap[normalizeHeaderKey('Mobile No')]) {
          rowMap[normalizeHeaderKey('Mobile No')] = String(obj.customerMobileNo);
        }

        const result = buildImportedItem(rowMap, `Record #${idx + 1}`, idx);
        if (result.error) {
          skippedReasons.push(result.error);
        } else if (result.item) {
          items.push(result.item);
          if (result.isClosed) closedCount += 1;
          else activeCount += 1;
        }
      });

      return { items, activeCount, closedCount, skippedReasons };
    } catch {
      return {
        items: [],
        activeCount: 0,
        closedCount: 0,
        skippedReasons: ['Invalid JSON file format.'],
      };
    }
  }

  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) {
    return {
      items: [],
      activeCount: 0,
      closedCount: 0,
      skippedReasons: ['CSV file must contain a header row and at least one package row.'],
    };
  }

  const headers = rows[0].map(normalizeHeaderKey);
  for (let i = 1; i < rows.length; i += 1) {
    const cells = rows[i];
    const rowMap: Record<string, string> = {};
    headers.forEach((h, colIdx) => {
      if (h) {
        rowMap[h] = cells[colIdx] ?? '';
      }
    });

    const result = buildImportedItem(rowMap, `Row ${i + 1}`, i);
    if (result.error) {
      skippedReasons.push(result.error);
    } else if (result.item) {
      items.push(result.item);
      if (result.isClosed) closedCount += 1;
      else activeCount += 1;
    }
  }

  return { items, activeCount, closedCount, skippedReasons };
}
