'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Printer, ShieldCheck, Users } from 'lucide-react';
import { ReactiveTiltCard } from '@/components/reactive/ReactiveFX';
import type { MembershipSummary } from '@/lib/types';
import { formatCardExpiry, formatIstDate } from '@/lib/dates';

export function DigitalMembershipCard({
  membership,
  showActions = true,
}: {
  membership: MembershipSummary;
  showActions?: boolean;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [downloading, setDownloading] = useState(false);

  const isFamily = membership.planCode === 'family';
  const isActive = membership.effectiveStatus === 'active';

  useEffect(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const payload = `${origin}/verify/${encodeURIComponent(membership.qrToken)}`;
    QRCode.toDataURL(payload, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [membership.qrToken]);

  async function downloadPng() {
    setDownloading(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1040;
      canvas.height = 640;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const grad = ctx.createLinearGradient(0, 0, 1040, 640);
      if (isFamily) {
        grad.addColorStop(0, '#0f172a');
        grad.addColorStop(0.55, '#1e3a8a');
        grad.addColorStop(1, '#0d9488');
      } else {
        grad.addColorStop(0, '#0f172a');
        grad.addColorStop(0.55, '#0f766e');
        grad.addColorStop(1, '#14b8a6');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(0, 0, 1040, 640, 36);
      ctx.fill();

      // Subtle glow circle
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.beginPath();
      ctx.arc(900, 90, 220, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 44px sans-serif';
      ctx.fillText('MediConnect', 64, 92);

      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '700 22px sans-serif';
      ctx.fillText(isFamily ? 'FAMILY HEALTH PASS (UP TO 5)' : 'INDIVIDUAL HEALTH PASS', 64, 130);

      // Status pill
      ctx.fillStyle = isActive ? '#10b981' : '#f43f5e';
      ctx.beginPath();
      ctx.roundRect(64, 162, 160, 42, 21);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 20px sans-serif';
      ctx.fillText(membership.effectiveStatus.toUpperCase(), 88, 190);

      // Member name & card number
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '600 18px sans-serif';
      ctx.fillText('CARD HOLDER', 64, 340);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 40px sans-serif';
      ctx.fillText(membership.memberName.toUpperCase().slice(0, 26), 64, 390);

      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '600 18px sans-serif';
      ctx.fillText('MEMBERSHIP NUMBER', 64, 465);
      ctx.fillStyle = '#5eead4';
      ctx.font = '700 34px monospace';
      ctx.fillText(membership.cardNumber, 64, 512);

      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '600 18px sans-serif';
      ctx.fillText('VALID THRU', 64, 575);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 26px sans-serif';
      ctx.fillText(formatIstDate(membership.endDate), 205, 575);

      if (qrDataUrl) {
        const img = new Image();
        await new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = qrDataUrl;
        });
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.roundRect(740, 270, 236, 236, 20);
        ctx.fill();
        ctx.drawImage(img, 756, 286, 204, 204);
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        ctx.font = '600 18px sans-serif';
        ctx.fillText('Scan at Partner Desk', 768, 540);
      }

      const link = document.createElement('a');
      link.download = `MediConnect-${membership.cardNumber}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-3">
      <ReactiveTiltCard maxTilt={6} ring>
        <div
          className={`relative overflow-hidden rounded-[22px] p-6 sm:p-7 text-white shadow-pass-glow ring-1 ring-white/15 ${
            isFamily ? 'mc-pass-family' : 'mc-pass-individual'
          }`}
        >
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -left-16 -bottom-16 h-44 w-44 rounded-full bg-brand-300/15 blur-2xl" />

        <div className="relative flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-brand-300" />
              <span className="font-display text-xl font-extrabold tracking-tight">MediConnect</span>
            </div>
            <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-brand-100 backdrop-blur">
              {isFamily ? <Users className="h-3 w-3" /> : null}
              {isFamily ? `Family Pass · ${1 + membership.familyCount}/5 Covered` : 'Individual Pass · 1 Member'}
            </div>
          </div>

          <span
            className={`rounded-full px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider ${
              isActive
                ? 'bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-300/40'
                : 'bg-rose-400/20 text-rose-200 ring-1 ring-rose-300/40'
            }`}
          >
            {membership.effectiveStatus.replace(/_/g, ' ')}
          </span>
        </div>

        <div className="relative mt-7 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div className="space-y-3 min-w-0">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-white/60">Primary Holder</div>
              <div className="font-display text-xl sm:text-2xl font-bold truncate">{membership.memberName}</div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-white/60">Membership Number</div>
              <div className="font-mono text-base sm:text-lg font-bold tracking-wider text-brand-200">
                {membership.cardNumber}
              </div>
            </div>
            <div className="flex items-center gap-6 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-white/60">Valid Thru</div>
                <div className="font-bold">{formatCardExpiry(membership.endDate)}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-widest text-white/60">City</div>
                <div className="font-bold">{membership.memberCity}</div>
              </div>
            </div>
          </div>

          {qrDataUrl && (
            <div data-qr-surface="true" className="shrink-0 self-start sm:self-end rounded-2xl bg-white p-2 shadow-lg">
              <img src={qrDataUrl} alt="Membership verification QR code" className="h-24 w-24 sm:h-28 sm:w-28" />
              <div className="mt-1 text-center text-[9px] font-bold uppercase tracking-wider text-slate-500">
                Scan to Verify
              </div>
            </div>
          )}
        </div>

        <div className="relative mt-5 flex flex-wrap gap-2 border-t border-white/15 pt-3.5 text-[11px] font-semibold text-white/85">
          <span className="rounded-md bg-white/10 px-2 py-0.5">Pathology 30%</span>
          <span className="rounded-md bg-white/10 px-2 py-0.5">Radiology 20%</span>
          <span className="rounded-md bg-white/10 px-2 py-0.5">Cardiac 20%</span>
          <span className="rounded-md bg-white/10 px-2 py-0.5">Admission 10%</span>
        </div>
        </div>
      </ReactiveTiltCard>

      {showActions && (
        <div className="no-print flex flex-wrap gap-2.5">
          <button onClick={downloadPng} disabled={downloading} className="mc-btn-primary flex-1 sm:flex-none">
            <Download className="h-4 w-4" />
            {downloading ? 'Preparing PNG...' : 'Download Card PNG'}
          </button>
          <button onClick={() => window.print()} className="mc-btn-secondary flex-1 sm:flex-none">
            <Printer className="h-4 w-4" />
            Print Card
          </button>
        </div>
      )}
    </div>
  );
}
