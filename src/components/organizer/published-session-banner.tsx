'use client';

import { Check, CheckCircle2, Copy, Link2, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { SessionDetailDto, ShareStatusDto } from '@/contracts/sessions';
import { formatInr } from '@/domain/money';

export type PublishedSessionBannerProps = {
  session: SessionDetailDto;
};

function formatShareStatusLabel(status: ShareStatusDto, isOrganizer: boolean): string {
  if (isOrganizer) return 'Self · Settled';
  switch (status) {
    case 'SETTLED':
      return 'Settled';
    case 'PENDING_VERIFICATION':
      return 'Pending Verification';
    case 'PARTIAL':
      return 'Partial';
    case 'UNPAID':
      return 'Unpaid';
  }
}

/**
 * Displays the published/settled session banner, copyable `/s/[slug]` player payment link
 * (with selectable URL fallback), and finalized per-player integer-paise share breakdown.
 */
export function PublishedSessionBanner({ session }: PublishedSessionBannerProps) {
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const relativePath = session.publicSlug ? `/s/${session.publicSlug}` : null;
  const shareUrl = relativePath ? `${origin}${relativePath}` : null;

  const allocatedTotalPaise = session.shares.reduce((sum, share) => sum + share.sharePaise, 0);

  async function handleCopy() {
    if (!shareUrl) return;
    setCopyFallback(false);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFallback(true);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-primary/30 bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="size-5 text-primary" />
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {session.status === 'SETTLED' ? 'Session Settled' : 'Session Published'}
            </h2>
            <p className="text-xs text-muted-foreground">
              Shares are locked. Share the link below with players to collect UPI payments.
            </p>
          </div>
        </div>

        <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-primary">
          {session.status}
        </span>
      </div>

      {shareUrl ? (
        <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Link2 className="size-3.5 text-primary" />
            <span>Shareable Player Link</span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              readOnly
              value={shareUrl}
              aria-label="Shareable public session link"
              onFocus={(event) => event.currentTarget.select()}
              className="h-9 flex-1 rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            />
            <Button type="button" variant="default" size="sm" onClick={handleCopy}>
              {copied ? (
                <>
                  <Check className="size-3.5" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy className="size-3.5" />
                  Copy Link
                </>
              )}
            </Button>
          </div>

          {copyFallback ? (
            <p className="text-xs text-muted-foreground">
              Clipboard access was blocked — select and copy the URL above manually.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            Finalized Shares ({session.shares.length})
          </span>
          <span className="font-mono font-medium text-foreground">
            Shares sum = {formatInr(allocatedTotalPaise)}
          </span>
        </div>

        <div className="divide-y divide-border rounded-xl border border-border bg-background">
          {session.shares.map((share) => (
            <div key={share.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-foreground">
                    {share.playerName}
                  </span>
                  <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {share.tier}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                      share.status === 'SETTLED'
                        ? 'bg-primary/10 text-primary'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {share.isOrganizer ? <ShieldCheck className="size-3" /> : null}
                    {formatShareStatusLabel(share.status, share.isOrganizer)}
                  </span>
                </div>
              </div>

              <span className="shrink-0 font-mono text-sm font-semibold text-foreground">
                {formatInr(share.sharePaise)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
