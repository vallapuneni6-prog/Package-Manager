import { formatCurrency, formatDateShort } from '../data/salonStore';

export interface ThermalInvoiceData {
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

export const SALON_LOGO_URL =
  '/assets/aistudio/557e7f2d12f299560f52b472f805a5c4_f9b9f4ec.jpg';

const THERMAL_FONT = '"Noto Sans Mono", ui-monospace, SFMono-Regular, monospace';

export function formatBranchTitle(branchName?: string): string {
  return (branchName || '')
    .replace(/^naturals[\s·\-]+/i, '')
    .trim()
    .toUpperCase();
}

export function formatWhatsAppPhone(mobileNo: string): string {
  const digits = (mobileNo || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

/** Opens the customer's WhatsApp chat window directly with NO text message so the user sends the image. */
export function buildWhatsAppChatUrl(mobileNo: string): string {
  const waPhone = formatWhatsAppPhone(mobileNo);
  return waPhone ? `https://wa.me/${waPhone}` : 'https://wa.me/';
}

/** Builds a clean, brand-neutral receipt text summary for direct WhatsApp sharing. */
export function buildInvoiceWhatsAppMessage(data: ThermalInvoiceData): string {
  const branchTitle = formatBranchTitle(data.branchName);
  const rawDate = (data.date || '').trim();
  const dateStr = rawDate
    ? formatDateShort(rawDate.includes('T') ? rawDate : `${rawDate}T12:00:00`)
    : '—';
  const isRegular = data.invoiceKind === 'regular';

  const header = branchTitle
    ? `*${branchTitle}*\n${isRegular ? 'Service Invoice' : 'Package Invoice'}`
    : isRegular
    ? '*Service Invoice*'
    : '*Package Invoice*';

  const lines: string[] = [
    header,
    '',
    `Customer: ${data.customerName}`,
    `Bill No: ${data.receiptNo}`,
    `Date: ${dateStr}`,
  ];

  if (isRegular) {
    lines.push(
      `Service Value (incl. GST): *${formatCurrency(data.latestServiceAmount)}*`
    );
  } else {
    lines.push(`Package: ${data.packageName}`);
    if (data.actionType === 'updated') {
      lines.push(`Previous Balance: ${formatCurrency(data.previousBalance)}`);
      lines.push(`Services Used Today: ${formatCurrency(data.latestServiceAmount)}`);
    } else if (data.latestServiceAmount > 0) {
      lines.push(`Initial Services: ${formatCurrency(data.latestServiceAmount)}`);
    }
    lines.push(`*Balance Service Value: ${formatCurrency(data.balanceServicesValue)}*`);
  }

  lines.push('', 'Thank you for visiting us!');
  return lines.join('\n');
}

/** Opens the exact customer's WhatsApp chat directly with the formatted receipt pre-filled. */
export function buildWhatsAppChatWithTextUrl(data: ThermalInvoiceData): string {
  const baseUrl = buildWhatsAppChatUrl(data.customerMobileNo);
  const text = encodeURIComponent(buildInvoiceWhatsAppMessage(data));
  return `${baseUrl}?text=${text}`;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

let cachedCleanLogoDataUrl: string | null = null;

/**
 * Converts the Naturals logo into crisp black ink on a completely transparent
 * background (eliminating any JPEG grayshade background).
 */
export function createMonochromeLogoCanvas(
  img: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  transparentBg = true
): HTMLCanvasElement {
  const offscreen = document.createElement('canvas');
  offscreen.width = targetWidth;
  offscreen.height = targetHeight;
  const oCtx = offscreen.getContext('2d');
  if (!oCtx) return offscreen;

  if (!transparentBg) {
    oCtx.fillStyle = '#ffffff';
    oCtx.fillRect(0, 0, targetWidth, targetHeight);
  }
  oCtx.drawImage(img, 0, 0, targetWidth, targetHeight);

  try {
    const imageData = oCtx.getImageData(0, 0, targetWidth, targetHeight);
    const px = imageData.data;

    // Detect inverted logos (e.g., white text on a solid dark background)
    let opaqueCount = 0;
    let darkCount = 0;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3];
      if (a < 40) continue;
      opaqueCount += 1;
      const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      if (lum < 128) darkCount += 1;
    }
    const shouldInvert = opaqueCount > 0 && darkCount / opaqueCount > 0.75;

    for (let i = 0; i < px.length; i += 4) {
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      const origAlpha = px[i + 3];

      // Preserve existing PNG transparency
      if (origAlpha < 40) {
        px[i] = 255;
        px[i + 1] = 255;
        px[i + 2] = 255;
        px[i + 3] = transparentBg ? 0 : 255;
        continue;
      }

      const alphaFactor = origAlpha / 255;
      const rawLum = 0.299 * r + 0.587 * g + 0.114 * b;
      const lum = shouldInvert ? 255 - rawLum : rawLum;

      // Treat near-white and light-gray JPEG compression noise as pure white/transparent
      if (lum >= 210) {
        px[i] = 255;
        px[i + 1] = 255;
        px[i + 2] = 255;
        px[i + 3] = transparentBg ? 0 : 255;
      } else if (lum <= 165) {
        // Pure solid thermal black ink
        px[i] = 0;
        px[i + 1] = 0;
        px[i + 2] = 0;
        px[i + 3] = transparentBg ? Math.round(alphaFactor * 255) : 255;
      } else {
        // Smooth anti-aliased edge between 165..210
        const inkStrength = (1 - (lum - 165) / (210 - 165)) * alphaFactor;
        if (transparentBg) {
          px[i] = 0;
          px[i + 1] = 0;
          px[i + 2] = 0;
          px[i + 3] = Math.round(inkStrength * 255);
        } else {
          const val = Math.round((1 - inkStrength) * 255);
          px[i] = val;
          px[i + 1] = val;
          px[i + 2] = val;
          px[i + 3] = 255;
        }
      }
    }
    oCtx.putImageData(imageData, 0, 0);
  } catch {
    // Keep drawn image if pixel access is restricted
  }

  return offscreen;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function fitDimensions(
  naturalW: number,
  naturalH: number,
  maxW: number,
  maxH: number
): { width: number; height: number } {
  const ratio = Math.min(maxW / naturalW, maxH / naturalH, 1);
  return {
    width: Math.max(1, Math.round(naturalW * ratio)),
    height: Math.max(1, Math.round(naturalH * ratio)),
  };
}

function trimTransparentCanvas(source: HTMLCanvasElement, pad = 2): HTMLCanvasElement | null {
  const ctx = source.getContext('2d');
  if (!ctx) return source;
  const { width, height } = source;
  const data = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 15) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  const cropX = Math.max(0, minX - pad);
  const cropY = Math.max(0, minY - pad);
  const cropW = Math.min(width - cropX, maxX - minX + 1 + pad * 2);
  const cropH = Math.min(height - cropY, maxY - minY + 1 + pad * 2);

  const trimmed = document.createElement('canvas');
  trimmed.width = cropW;
  trimmed.height = cropH;
  const tCtx = trimmed.getContext('2d');
  if (!tCtx) return source;
  tCtx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return trimmed;
}

export const MAX_BRANCH_LOGO_DATA_URL_LENGTH = 120000;

/**
 * Converts any uploaded branch logo (PNG/JPG/WebP/SVG, color, transparent, or light-on-dark)
 * into a crisp pure-black transparent PNG data URL sized for thermal printing & Firestore storage.
 */
export async function convertUploadedLogoToThermalDataUrl(file: File): Promise<string> {
  const isImage =
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|svg|gif|bmp)$/i.test(file.name);
  if (!isImage) {
    throw new Error('Please upload an image file (PNG, JPG, WebP, or SVG).');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Logo image must be smaller than 5 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);
  if (!img || img.naturalWidth < 1 || img.naturalHeight < 1) {
    throw new Error('Unable to load that image. Please try a PNG or JPG file.');
  }

  const attemptSizes: [number, number][] = [
    [420, 160],
    [280, 110],
  ];

  for (const [maxW, maxH] of attemptSizes) {
    const dims = fitDimensions(img.naturalWidth, img.naturalHeight, maxW, maxH);
    const mono = createMonochromeLogoCanvas(img, dims.width, dims.height, true);
    const trimmed = trimTransparentCanvas(mono, 2);
    if (!trimmed) {
      throw new Error('Could not detect any logo shapes in that image. Please try another file.');
    }
    const dataUrl = trimmed.toDataURL('image/png');
    if (dataUrl.length <= 100000 || (maxW === 280 && dataUrl.length <= MAX_BRANCH_LOGO_DATA_URL_LENGTH)) {
      return dataUrl;
    }
  }

  throw new Error('This logo is too detailed for thermal receipt storage. Try a simpler logo PNG.');
}

export async function getPureBlackLogoDataUrl(): Promise<string | null> {
  if (cachedCleanLogoDataUrl) return cachedCleanLogoDataUrl;
  const img = await loadImage(SALON_LOGO_URL);
  if (!img || img.naturalWidth < 20 || img.naturalHeight < 20) return null;
  const maxWidth = 640;
  const height = Math.round((maxWidth * img.naturalHeight) / img.naturalWidth);
  const canvas = createMonochromeLogoCanvas(img, maxWidth, height, true);
  try {
    cachedCleanLogoDataUrl = canvas.toDataURL('image/png');
    return cachedCleanLogoDataUrl;
  } catch {
    return null;
  }
}

function drawSolidLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  color = '#111827'
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawDashedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  color = '#475569'
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.restore();
}

function drawKeyValueRow(
  ctx: CanvasRenderingContext2D,
  xLeft: number,
  xRight: number,
  y: number,
  label: string,
  value: string,
  options?: {
    fontSize?: number;
    weight?: number;
  }
) {
  const fontSize = options?.fontSize ?? 12;
  const weight = options?.weight ?? 600;

  ctx.textBaseline = 'top';
  ctx.font = `${weight} ${fontSize}px ${THERMAL_FONT}`;
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'left';
  ctx.fillText(label, xLeft, y);

  ctx.textAlign = 'right';
  ctx.fillText(value, xRight, y);
}

export function buildInvoiceFileName(data: ThermalInvoiceData): string {
  const safeCustomerName = data.customerName
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return `${data.receiptNo}_${safeCustomerName || 'Customer'}_Invoice.png`;
}

export async function renderThermalInvoiceBlob(
  data: ThermalInvoiceData
): Promise<Blob | null> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts if font readiness check fails
    }
  }

  const customLogoSrc = (data.branchLogoDataUrl || '').trim();
  const isCustomLogo = Boolean(customLogoSrc);
  const logoImg = await loadImage(isCustomLogo ? customLogoSrc : SALON_LOGO_URL);
  const hasUsableLogo = Boolean(
    logoImg && logoImg.naturalWidth > 0 && logoImg.naturalHeight > 0
  );

  const logicalWidth = 340;
  const padX = 18;
  const contentWidth = logicalWidth - padX * 2;
  const rightX = logicalWidth - padX;

  const maxLogoW = Math.round(contentWidth * 0.78);
  const maxLogoH = 72;
  let logoDrawWidth = maxLogoW;
  let logoDrawHeight = 56;
  if (hasUsableLogo && logoImg) {
    if (isCustomLogo) {
      const ratio = Math.min(
        maxLogoW / logoImg.naturalWidth,
        maxLogoH / logoImg.naturalHeight
      );
      logoDrawWidth = Math.max(1, Math.round(logoImg.naturalWidth * ratio));
      logoDrawHeight = Math.max(1, Math.round(logoImg.naturalHeight * ratio));
    } else {
      logoDrawHeight = Math.round(
        (logoDrawWidth * logoImg.naturalHeight) / logoImg.naturalWidth
      );
    }
  }
  const logoDrawX = Math.round((logicalWidth - logoDrawWidth) / 2);

  const branchTitle = formatBranchTitle(data.branchName);

  const branchAddressLines: string[] = [];
  const rawAddr = (data.branchAddress || '').trim().toUpperCase();
  if (rawAddr) {
    const words = rawAddr.split(/\s+/);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length > 38 && line) {
        branchAddressLines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) branchAddressLines.push(line);
  }

  const gstinText = (data.branchGstin || '').trim().toUpperCase();
  const phoneText = (data.branchPhone || '').trim();
  const metaLines: string[] = [];
  if (gstinText && phoneText) {
    const combined = `GSTIN: ${gstinText} | PHONE: ${phoneText}`;
    if (combined.length <= 42) {
      metaLines.push(combined);
    } else {
      metaLines.push(`GSTIN: ${gstinText}`);
      metaLines.push(`PHONE: ${phoneText}`);
    }
  } else if (gstinText) {
    metaLines.push(`GSTIN: ${gstinText}`);
  } else if (phoneText) {
    metaLines.push(`PHONE: ${phoneText}`);
  }

  const logoSectionHeight = hasUsableLogo
    ? logoDrawHeight + 10
    : isCustomLogo
    ? 0
    : 24 + 20;

  const detailsHeight =
    (branchTitle ? 20 : 0) +
    branchAddressLines.length * 15 +
    metaLines.length * 15 +
    (branchTitle || branchAddressLines.length > 0 || metaLines.length > 0 ? 10 : 0);

  const headerBlockHeight = logoSectionHeight + detailsHeight;

  const isRegularInvoice = data.invoiceKind === 'regular';
  const hasExtraToCollect = !isRegularInvoice && data.balanceServicesValue < 0;
  const isPackageClosed = !isRegularInvoice && data.balanceServicesValue <= 0;

  let y = 16;
  y += headerBlockHeight;
  y += 12;
  y += 22 + 22 + 6;
  y += 12;
  if (isRegularInvoice) {
    y += 22 + 6; // BILL NO & DATE
    y += 10 + 20 + 12; // dashed + SERVICE INVOICE + dashed
    y += 26 + 8; // SERVICE VALUE (INCL. GST)
    y += 14;
    y += 20 + 20 + 14; // Footer
  } else {
    y += 22 + 12;
    y += 22 + 6;
    y += 12;
    y += 22;
    y += 12;
    if (data.actionType === 'updated') {
      y += 22 + 22 + 8;
    } else {
      y += 22 + 8;
    }
    y += 12;
    y += 26 + 8;
    y += 14;
    if (hasExtraToCollect) {
      y += 22 + 12;
    }
    if (isPackageClosed) {
      y += 22 + 12;
    }
    y += 20 + 20 + 14;
  }

  const logicalHeight = y;
  const scale = 3;

  const canvas = document.createElement('canvas');
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.scale(scale, scale);

  // Pure white thermal receipt background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  let curY = 16;

  // 1. Branch Custom Pure Black Logo (drawn directly) or Default Naturals Logo + Branch Details
  if (hasUsableLogo && logoImg) {
    if (isCustomLogo) {
      ctx.drawImage(logoImg, logoDrawX, curY, logoDrawWidth, logoDrawHeight);
    } else {
      const bwLogo = createMonochromeLogoCanvas(
        logoImg,
        logoDrawWidth * scale,
        logoDrawHeight * scale,
        true
      );
      ctx.drawImage(bwLogo, logoDrawX, curY, logoDrawWidth, logoDrawHeight);
    }
    curY += logoDrawHeight + 10;
  } else if (!isCustomLogo) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000000';
    ctx.font = `700 20px ${THERMAL_FONT}`;
    ctx.fillText('naturals', logicalWidth / 2, curY);
    curY += 24;
    ctx.font = `500 11px ${THERMAL_FONT}`;
    ctx.fillText("India's No.1 hair and beauty salon", logicalWidth / 2, curY);
    curY += 20;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#000000';
  if (branchTitle) {
    ctx.font = `700 14px ${THERMAL_FONT}`;
    ctx.fillText(branchTitle, logicalWidth / 2, curY);
    curY += 20;
  }
  ctx.font = `600 10.5px ${THERMAL_FONT}`;
  for (const addrLine of branchAddressLines) {
    ctx.fillText(addrLine, logicalWidth / 2, curY);
    curY += 15;
  }
  for (const metaLine of metaLines) {
    ctx.fillText(metaLine, logicalWidth / 2, curY);
    curY += 15;
  }
  if (branchTitle || branchAddressLines.length > 0 || metaLines.length > 0) {
    curY += 10;
  }

  drawSolidLine(ctx, padX, rightX, curY);
  curY += 12;

  // 2. Customer Block
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#000000';
  ctx.font = `700 12px ${THERMAL_FONT}`;
  ctx.fillText(`NAME: ${data.customerName.toUpperCase()}`, padX, curY);
  curY += 22;
  ctx.fillText(`PHONE: ${data.customerMobileNo}`, padX, curY);
  curY += 28;

  drawSolidLine(ctx, padX, rightX, curY);
  curY += 12;

  // 3. Package & Receipt/Date Row
  const formattedDate = formatDateShort(`${data.date}T12:00:00`).toUpperCase();
  if (!isRegularInvoice) {
    ctx.font = `600 11.5px ${THERMAL_FONT}`;
    ctx.fillText(`PACKAGE: ${data.packageName.toUpperCase()}`, padX, curY);
    curY += 24;
  }

  ctx.font = `600 11.5px ${THERMAL_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(`BILL NO: ${data.receiptNo}`, padX, curY);
  ctx.textAlign = 'right';
  ctx.fillText(`DATE: ${formattedDate}`, rightX, curY);
  curY += 26;

  drawDashedLine(ctx, padX, rightX, curY);
  curY += 10;

  // 4. Section Title
  ctx.textAlign = 'center';
  ctx.font = `700 12px ${THERMAL_FONT}`;
  ctx.fillText(
    isRegularInvoice ? 'SERVICE INVOICE' : 'BALANCE SERVICE INVOICE',
    logicalWidth / 2,
    curY
  );
  curY += 20;

  drawDashedLine(ctx, padX, rightX, curY);
  curY += 12;

  if (isRegularInvoice) {
    drawKeyValueRow(
      ctx,
      padX,
      rightX,
      curY,
      'SERVICE VALUE (INCL. GST):',
      formatCurrency(data.latestServiceAmount),
      { fontSize: 13, weight: 700 }
    );
    curY += 34;

    drawSolidLine(ctx, padX, rightX, curY);
    curY += 14;
  } else {
    // 5. Breakdown Rows
    if (data.actionType === 'updated') {
      drawKeyValueRow(
        ctx,
        padX,
        rightX,
        curY,
        'PREVIOUS BALANCE:',
        formatCurrency(data.previousBalance),
        { fontSize: 12, weight: 600 }
      );
      curY += 22;
      drawKeyValueRow(
        ctx,
        padX,
        rightX,
        curY,
        'TODAY SERVICES VALUE:',
        formatCurrency(data.latestServiceAmount),
        { fontSize: 12, weight: 600 }
      );
      curY += 30;
    } else {
      drawKeyValueRow(
        ctx,
        padX,
        rightX,
        curY,
        'INITIAL SERVICES VALUE USED:',
        formatCurrency(data.servicesValueUsed),
        { fontSize: 11.5, weight: 600 }
      );
      curY += 30;
    }

    drawSolidLine(ctx, padX, rightX, curY);
    curY += 12;

    // 6. Balance Services Value Row
    drawKeyValueRow(
      ctx,
      padX,
      rightX,
      curY,
      'BALANCE SERVICES VALUE:',
      formatCurrency(data.balanceServicesValue),
      { fontSize: 14, weight: 700 }
    );
    curY += 34;

    drawSolidLine(ctx, padX, rightX, curY);
    curY += 12;

    if (hasExtraToCollect) {
      drawKeyValueRow(
        ctx,
        padX,
        rightX,
        curY,
        'EXTRA AMOUNT TO COLLECT:',
        formatCurrency(Math.abs(data.balanceServicesValue)),
        { fontSize: 12, weight: 700 }
      );
      curY += 22;
      drawSolidLine(ctx, padX, rightX, curY);
      curY += 12;
    }

    if (isPackageClosed) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#000000';
      ctx.font = `700 12px ${THERMAL_FONT}`;
      ctx.fillText('*** PACKAGE CLOSED ***', logicalWidth / 2, curY);
      curY += 22;
      drawSolidLine(ctx, padX, rightX, curY);
      curY += 12;
    } else {
      curY += 2;
    }
  }

  // 7. Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = `700 12px ${THERMAL_FONT}`;
  ctx.fillText('THANK YOU VISIT AGAIN!', logicalWidth / 2, curY);
  curY += 20;
  ctx.font = `600 11px ${THERMAL_FONT}`;
  ctx.fillText('--------*--------*--------', logicalWidth / 2, curY);

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

function triggerTempBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface WhatsAppImageShareResult {
  mode: 'native-share' | 'clipboard-and-chat' | 'file-and-chat' | 'error';
  message: string;
}

/**
 * Shares the thermal invoice strictly as a PNG image (never text).
 * - On mobile devices supporting Web Share Level 2, shares the PNG image file directly.
 * - On desktop browsers (where wa.me cannot attach files via URL), copies the PNG image
 *   to the clipboard (or saves the PNG file if clipboard image write is unavailable) and
 *   opens the customer's empty WhatsApp chat window directly so the image can be pasted/attached.
 */
export async function shareInvoiceImageOnWhatsApp(
  data: ThermalInvoiceData,
  preRenderedBlob?: Blob | null
): Promise<WhatsAppImageShareResult> {
  const blob = preRenderedBlob ?? (await renderThermalInvoiceBlob(data));
  if (!blob) {
    return {
      mode: 'error',
      message: 'Unable to generate invoice image. Please try again.',
    };
  }

  const fileName = buildInvoiceFileName(data);
  const imageFile = new File([blob], fileName, { type: 'image/png' });
  const isMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  // Mobile native share sends the actual PNG image file with no text
  if (
    isMobile &&
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [imageFile] })
  ) {
    try {
      await navigator.share({ files: [imageFile] });
      return {
        mode: 'native-share',
        message: 'Invoice image shared.',
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          mode: 'native-share',
          message: 'Share cancelled.',
        };
      }
      // Fall through to clipboard + chat fallback
    }
  }

  const status = await copyInvoiceImageOnly(data, blob);
  if (status === 'copied') {
    return {
      mode: 'clipboard-and-chat',
      message:
        'Invoice image copied. Open the customer WhatsApp chat and press Paste (Ctrl+V) to send.',
    };
  }
  if (status === 'downloaded') {
    return {
      mode: 'file-and-chat',
      message:
        'Invoice PNG downloaded. Attach the saved image in the customer WhatsApp chat to send.',
    };
  }
  return {
    mode: 'error',
    message: 'Unable to prepare invoice image. Please try again.',
  };
}

/**
 * Initiates clipboard image write synchronously inside the click gesture before
 * an <a href={wa.me} target="_blank"> tab steals focus, falling back to PNG download.
 */
export async function copyInvoiceImageOnly(
  data: ThermalInvoiceData,
  preRenderedBlob?: Blob | null
): Promise<'copied' | 'downloaded' | 'failed'> {
  const canClipboardImage =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.clipboard?.write) &&
    typeof ClipboardItem !== 'undefined';

  if (canClipboardImage) {
    let resolvedBlob: Blob | null = preRenderedBlob ?? null;
    try {
      const itemData: Blob | Promise<Blob> = preRenderedBlob
        ? preRenderedBlob
        : renderThermalInvoiceBlob(data).then((b) => {
            resolvedBlob = b;
            if (!b) throw new Error('Invoice image render failed');
            return b;
          });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': itemData })]);
      return 'copied';
    } catch {
      const fallback = resolvedBlob ?? (await renderThermalInvoiceBlob(data));
      if (!fallback) return 'failed';
      triggerTempBlobDownload(fallback, buildInvoiceFileName(data));
      return 'downloaded';
    }
  }

  const blob = preRenderedBlob ?? (await renderThermalInvoiceBlob(data));
  if (!blob) return 'failed';
  triggerTempBlobDownload(blob, buildInvoiceFileName(data));
  return 'downloaded';
}
