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
}

const SALON_LOGO_URL =
  '/assets/aistudio/WhatsApp_Image_2026-12-16_at_5.25.25_PM_2d80160d.jpeg';

const THERMAL_FONT = '"Noto Sans Mono", ui-monospace, SFMono-Regular, monospace';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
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

export async function downloadThermalInvoiceImage(
  data: ThermalInvoiceData
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts if font readiness check fails
    }
  }

  const logoImg = await loadImage(SALON_LOGO_URL);

  const logicalWidth = 340;
  const padX = 18;
  const contentWidth = logicalWidth - padX * 2;
  const rightX = logicalWidth - padX;

  let logoDrawHeight = 128;
  let cropX = 0;
  let cropY = 0;
  let cropW = 0;
  let cropH = 0;

  if (logoImg && logoImg.naturalWidth > 20 && logoImg.naturalHeight > 20) {
    cropX = 6;
    cropY = 3;
    cropW = logoImg.naturalWidth - 10;
    cropH = logoImg.naturalHeight - 10;
    logoDrawHeight = Math.round((contentWidth * cropH) / cropW);
  }

  const hasExtraToCollect = data.balanceServicesValue < 0;
  const isPackageClosed = data.balanceServicesValue <= 0;

  let y = 16;
  y += logoDrawHeight + 10; // Header + gap
  y += 12; // Solid line + gap
  y += 22 + 22 + 6; // NAME + PHONE
  y += 12; // Solid line + gap
  y += 22 + 12; // PACKAGE + gap
  y += 22 + 6; // BILL NO + DATE
  y += 12; // Dashed line + gap
  y += 22; // BALANCE SERVICE INVOICE heading
  y += 12; // Dashed line + gap
  if (data.actionType === 'updated') {
    y += 22 + 22 + 8; // PREVIOUS BALANCE + TODAY SERVICES VALUE
  } else {
    y += 22 + 8; // INITIAL SERVICES VALUE USED
  }
  y += 12; // Solid line + gap
  y += 26 + 8; // BALANCE SERVICES VALUE
  y += 14; // Solid line + gap
  if (hasExtraToCollect) {
    y += 22 + 12; // EXTRA AMOUNT TO COLLECT + Solid line + gap
  }
  if (isPackageClosed) {
    y += 22 + 12; // *** PACKAGE CLOSED *** + Solid line + gap
  }
  y += 20 + 20 + 14; // THANK YOU VISIT AGAIN! + --------*--------*-------- + bottom margin

  const logicalHeight = y;
  const scale = 3;

  const canvas = document.createElement('canvas');
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to initialize canvas for invoice export.');
  }

  ctx.scale(scale, scale);

  // Crisp white thermal paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  let curY = 16;

  // 1. Salon Header (cropped logo image or fallback text)
  if (logoImg && cropW > 0 && cropH > 0) {
    ctx.drawImage(
      logoImg,
      cropX,
      cropY,
      cropW,
      cropH,
      padX,
      curY,
      contentWidth,
      logoDrawHeight
    );
    curY += logoDrawHeight + 10;
  } else {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000000';
    ctx.font = `700 20px ${THERMAL_FONT}`;
    ctx.fillText('naturals', logicalWidth / 2, curY);
    curY += 24;
    ctx.font = `500 11px ${THERMAL_FONT}`;
    ctx.fillText("India's No.1 hair and beauty salon", logicalWidth / 2, curY);
    curY += 20;
    ctx.font = `700 14px ${THERMAL_FONT}`;
    ctx.fillText('MADINAGUDA', logicalWidth / 2, curY);
    curY += 20;
    ctx.font = `600 10.5px ${THERMAL_FONT}`;
    ctx.fillText('PLOT NO.92, 3RD FLOOR, SPRING CHAMBERS,', logicalWidth / 2, curY);
    curY += 15;
    ctx.fillText('MADINAGUDA, HYDERABAD, 500049', logicalWidth / 2, curY);
    curY += 16;
    ctx.fillText('GSTIN: 36ACBFA9565H1Z6 | PHONE: 8885879444', logicalWidth / 2, curY);
    curY += 25;
  }

  drawSolidLine(ctx, padX, rightX, curY);
  curY += 12;

  // 2. Customer Block (NAME & PHONE matching original receipt)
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
  ctx.font = `600 11.5px ${THERMAL_FONT}`;
  ctx.fillText(`PACKAGE: ${data.packageName.toUpperCase()}`, padX, curY);
  curY += 24;

  const formattedDate = formatDateShort(`${data.date}T12:00:00`).toUpperCase();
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
  ctx.fillText('BALANCE SERVICE INVOICE', logicalWidth / 2, curY);
  curY += 20;

  drawDashedLine(ctx, padX, rightX, curY);
  curY += 12;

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

  // 6. Prominent Balance Services Value Row (matching TOTAL AMOUNT row)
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

  // 7. Original Receipt Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#000000';
  ctx.font = `700 12px ${THERMAL_FONT}`;
  ctx.fillText('THANK YOU VISIT AGAIN!', logicalWidth / 2, curY);
  curY += 20;
  ctx.font = `600 11px ${THERMAL_FONT}`;
  ctx.fillText('--------*--------*--------', logicalWidth / 2, curY);

  const safeCustomerName = data.customerName
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const fileName = `${data.receiptNo}_${safeCustomerName || 'Customer'}_Invoice.png`;

  await new Promise<void>((resolve) => {
    canvas.toBlob((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const dataUrl = canvas.toDataURL('image/png', 1.0);
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      resolve();
    }, 'image/png');
  });
}
