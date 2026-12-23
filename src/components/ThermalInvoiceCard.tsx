import React, { useEffect, useState } from 'react';
import { formatCurrency, formatDateShort } from '../data/salonStore';
import {
  formatBranchTitle,
  getPureBlackLogoDataUrl,
  SALON_LOGO_URL,
  ThermalInvoiceData,
} from '../utils/thermalInvoicePdf';

interface ThermalInvoiceCardProps {
  invoice: ThermalInvoiceData;
  fallbackBranchName?: string;
}

export const ThermalInvoiceCard: React.FC<ThermalInvoiceCardProps> = ({
  invoice,
  fallbackBranchName,
}) => {
  const [logoSrc, setLogoSrc] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const branchTitle = formatBranchTitle(invoice.branchName || fallbackBranchName);
  const customLogoSrc = (invoice.branchLogoDataUrl || '').trim();
  const isCustomLogo = Boolean(customLogoSrc);

  useEffect(() => {
    let active = true;
    setLogoFailed(false);
    if (isCustomLogo) {
      setLogoSrc(customLogoSrc);
      return () => {
        active = false;
      };
    }

    getPureBlackLogoDataUrl().then((cleanUrl) => {
      if (!active) return;
      if (cleanUrl) {
        setLogoSrc(cleanUrl);
      } else {
        setLogoSrc(SALON_LOGO_URL);
      }
    });
    return () => {
      active = false;
    };
  }, [customLogoSrc, isCustomLogo]);

  return (
    <div className="thermal-receipt-sheet font-thermal w-full max-w-[340px] min-w-0 bg-white border border-slate-300 shadow-sm px-3.5 sm:px-4 py-4 text-black text-[12px] leading-snug break-words">
      {/* Branch Custom Logo or Default Pure Black Naturals Logo + Dynamic Branch Details */}
      <div className="pb-2.5 border-b border-slate-900 text-center space-y-1">
        {!logoFailed && logoSrc ? (
          <div className="thermal-logo-wrap">
            <img
              src={logoSrc}
              alt={
                isCustomLogo
                  ? branchTitle || 'Salon logo'
                  : "Naturals - India's No.1 hair and beauty salon"
              }
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className={
                isCustomLogo
                  ? 'max-h-[72px] max-w-[78%] w-auto h-auto mx-auto object-contain'
                  : 'thermal-logo-img'
              }
            />
          </div>
        ) : logoFailed ? (
          !isCustomLogo ? (
            <div className="space-y-0.5 text-center font-semibold pb-1">
              <p className="text-lg font-bold tracking-tight lowercase">naturals</p>
              <p className="text-[11px] font-medium">
                India&apos;s No.1 hair and beauty salon
              </p>
            </div>
          ) : null
        ) : (
          <div className="h-[56px] w-full" aria-hidden="true" />
        )}

        <div className="space-y-0.5 text-center font-semibold">
          {branchTitle && (
            <p className="text-sm font-bold tracking-wide uppercase">
              {branchTitle}
            </p>
          )}
          {invoice.branchAddress && (
            <p className="text-[10.5px] leading-tight uppercase">
              {invoice.branchAddress}
            </p>
          )}
          {(invoice.branchGstin || invoice.branchPhone) && (
            <p className="text-[10.5px] uppercase">
              {invoice.branchGstin ? `GSTIN: ${invoice.branchGstin}` : ''}
              {invoice.branchGstin && invoice.branchPhone ? ' | ' : ''}
              {invoice.branchPhone ? `PHONE: ${invoice.branchPhone}` : ''}
            </p>
          )}
        </div>
      </div>

      {/* Customer Name & Phone */}
      <div className="py-2.5 border-b border-slate-900 space-y-1 font-bold text-[12px]">
        <p>NAME: {invoice.customerName.toUpperCase()}</p>
        <p className="tabular-nums">PHONE: {invoice.customerMobileNo}</p>
      </div>

      {/* Package & Bill/Date Row */}
      <div className="py-2.5 border-b border-dashed border-slate-600 space-y-1.5 font-semibold text-[11.5px]">
        {invoice.invoiceKind !== 'regular' && (
          <p className="tabular-nums">
            PACKAGE: {invoice.packageName.toUpperCase()}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 tabular-nums">
          <span>BILL NO: {invoice.receiptNo}</span>
          <span>
            DATE: {formatDateShort(`${invoice.date}T12:00:00`).toUpperCase()}
          </span>
        </div>
      </div>

      {/* Invoice Title */}
      <div className="py-2 border-b border-dashed border-slate-600 text-center">
        <p className="text-[12px] font-bold tracking-wide">
          {invoice.invoiceKind === 'regular'
            ? 'SERVICE INVOICE'
            : 'BALANCE SERVICE INVOICE'}
        </p>
      </div>

      {invoice.invoiceKind === 'regular' ? (
        <div className="py-3 border-b border-slate-900 flex items-center justify-between gap-2 text-[13px] font-bold">
          <span>SERVICE VALUE (INCL. GST):</span>
          <span className="tabular-nums">
            {formatCurrency(invoice.latestServiceAmount)}
          </span>
        </div>
      ) : (
        <>
          {/* Balance Breakdown */}
          {invoice.actionType === 'updated' ? (
            <>
              <div className="py-2.5 border-b border-slate-900 space-y-1.5 font-semibold text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span>PREVIOUS BALANCE:</span>
                  <span className="tabular-nums">
                    {formatCurrency(invoice.previousBalance)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>TODAY SERVICES VALUE:</span>
                  <span className="tabular-nums">
                    {formatCurrency(invoice.latestServiceAmount)}
                  </span>
                </div>
              </div>
              <div className="py-2.5 border-b border-slate-900 flex items-center justify-between gap-2 text-[14px] font-bold">
                <span>BALANCE SERVICES VALUE:</span>
                <span className="tabular-nums">
                  {formatCurrency(invoice.balanceServicesValue)}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="py-2.5 border-b border-slate-900 font-semibold text-[11.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span>INITIAL SERVICES VALUE USED:</span>
                  <span className="tabular-nums">
                    {formatCurrency(invoice.servicesValueUsed)}
                  </span>
                </div>
              </div>
              <div className="py-2.5 border-b border-slate-900 flex items-center justify-between gap-2 text-[14px] font-bold">
                <span>BALANCE SERVICES VALUE:</span>
                <span className="tabular-nums">
                  {formatCurrency(invoice.balanceServicesValue)}
                </span>
              </div>
            </>
          )}

          {invoice.balanceServicesValue < 0 && (
            <div className="py-2 border-b border-slate-900 flex items-center justify-between gap-2 text-[12px] font-bold">
              <span>EXTRA AMOUNT TO COLLECT:</span>
              <span className="tabular-nums">
                {formatCurrency(Math.abs(invoice.balanceServicesValue))}
              </span>
            </div>
          )}

          {invoice.balanceServicesValue <= 0 && (
            <div className="py-2 border-b border-slate-900 text-center text-[12px] font-bold tracking-wide">
              *** PACKAGE CLOSED ***
            </div>
          )}
        </>
      )}

      {/* Thermal Receipt Footer */}
      <div className="pt-3 text-center space-y-1">
        <p className="text-[12px] font-bold">THANK YOU VISIT AGAIN!</p>
        <p className="text-[11px] font-semibold tracking-wider">
          --------*--------*--------
        </p>
      </div>
    </div>
  );
};
