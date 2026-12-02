'use client';

import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  QrCode,
} from 'lucide-react';
import Image from 'next/image';
import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatInr, type Paise } from '@/domain/money';
import { buildUpiPayUri } from '@/domain/upi';

export type UpiQrPanelProps = {
  upiVpa: string | null;
  payeeName: string;
  amountPaise: Paise;
  sessionDate: string;
  playerName: string;
};

/**
 * Renders the pre-filled `upi://pay` deep link button, scannable QR code PNG,
 * and one-tap copyable UPI VPA fallback. Expanded by default on desktop (`md:`)
 * and collapsed behind a mobile toggle below `md`.
 */
export function UpiQrPanel({
  upiVpa,
  payeeName,
  amountPaise,
  sessionDate,
  playerName,
}: UpiQrPanelProps) {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cleanVpa = upiVpa?.trim() ?? '';
  const hasValidAmount = Number.isSafeInteger(amountPaise) && amountPaise > 0;

  const upiUri = useMemo(() => {
    if (!cleanVpa || !hasValidAmount) {
      return null;
    }

    try {
      return buildUpiPayUri({
        vpa: cleanVpa,
        payeeName,
        amountPaise,
        sessionDate,
        playerName,
      });
    } catch {
      return null;
    }
  }, [cleanVpa, payeeName, amountPaise, sessionDate, playerName, hasValidAmount]);

  useEffect(() => {
    if (!upiUri) {
      setQrDataUrl(null);
      setQrStatus('idle');
      return;
    }

    let cancelled = false;
    setQrStatus('loading');

    QRCode.toDataURL(upiUri, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
          setQrStatus('ready');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl(null);
          setQrStatus('error');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [upiUri]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopyVpa() {
    if (!cleanVpa) {
      return;
    }

    try {
      await navigator.clipboard.writeText(cleanVpa);
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
    }
  }

  if (!cleanVpa) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-950">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div className="space-y-1">
            <p className="font-medium">Organizer UPI ID is not configured yet</p>
            <p className="text-xs text-amber-800">
              You can pay {payeeName} directly (or in cash) and submit your claim below.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const formattedAmount = hasValidAmount ? formatInr(amountPaise) : null;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
      {upiUri && formattedAmount ? (
        <a
          href={upiUri}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 md:hidden"
        >
          <span>Pay {formattedAmount} via UPI</span>
          <ExternalLink className="size-4" />
        </a>
      ) : (
        <div className="rounded-lg border border-dashed border-border bg-background px-3 py-2.5 text-center text-xs text-muted-foreground">
          Enter an amount above ₹0 below to generate a pre-filled UPI link and QR code.
        </div>
      )}

      <button
        type="button"
        onClick={() => setMobileExpanded((prev) => !prev)}
        aria-expanded={mobileExpanded}
        className="flex w-full items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted md:hidden"
      >
        <span className="inline-flex items-center gap-1.5">
          <QrCode className="size-3.5 text-muted-foreground" />
          <span>{mobileExpanded ? 'Hide QR code & UPI ID' : 'Show QR code / Copy UPI ID'}</span>
        </span>
        {mobileExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
      </button>

      <div className={mobileExpanded ? 'space-y-3' : 'hidden space-y-3 md:block'}>
        {upiUri && (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-white p-3">
            {qrStatus === 'loading' && (
              <output
                aria-label="Generating UPI QR code"
                className="block size-[180px] animate-pulse rounded-lg bg-muted"
              />
            )}

            {qrStatus === 'ready' && qrDataUrl && (
              <Image
                src={qrDataUrl}
                alt={`UPI QR code to pay ${formattedAmount ?? ''} to ${payeeName}`}
                width={180}
                height={180}
                unoptimized
                className="size-[180px] rounded-md"
              />
            )}

            {qrStatus === 'error' && (
              <div className="flex flex-col items-center gap-1.5 py-4 text-center text-xs text-muted-foreground">
                <AlertCircle className="size-5 text-amber-600" />
                <p>Could not render QR code. Copy the UPI ID below to pay {formattedAmount}.</p>
              </div>
            )}

            <p className="text-center text-xs text-muted-foreground">
              Scan with GPay, PhonePe, Paytm, or BHIM · Paying{' '}
              <span className="font-medium text-foreground">{payeeName}</span>
            </p>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              UPI ID
            </p>
            <p className="truncate font-mono text-xs font-medium text-foreground">{cleanVpa}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={handleCopyVpa}>
            {copied ? (
              <>
                <Check className="size-3.5 text-emerald-600" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" />
                <span>Copy UPI ID</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
