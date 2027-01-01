import { useMemo } from 'react';
import { Printer, QrCode, X } from 'lucide-react';
import type { Medication } from '../types';
import { formatShortDate, getBarcodeValue } from '../lib/format';

interface BarcodeQrModalProps {
  medication: Medication | null;
  pharmacyName?: string;
  onClose: () => void;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function BarcodeQrModal({ medication, pharmacyName, onClose }: BarcodeQrModalProps) {
  const code = medication ? getBarcodeValue(medication) : '';

  const bars = useMemo(() => {
    if (!code) return [];
    const widths: { x: number; w: number }[] = [];
    let x = 8;
    // Start guard
    widths.push({ x, w: 2 }); x += 4;
    widths.push({ x, w: 2 }); x += 5;
    for (let i = 0; i < code.length; i += 1) {
      const charCode = code.charCodeAt(i);
      for (let b = 0; b < 5; b += 1) {
        const wide = ((charCode >> b) & 1) === 1;
        const w = wide ? 3 : 1.5;
        if (b % 2 === 0) widths.push({ x, w });
        x += w + 1.5;
      }
      x += 2;
    }
    // End guard
    widths.push({ x, w: 2 }); x += 4;
    widths.push({ x, w: 2 });
    return widths;
  }, [code]);

  const barcodeTotalWidth = useMemo(() => {
    if (bars.length === 0) return 220;
    const last = bars[bars.length - 1];
    return Math.ceil(last.x + last.w + 10);
  }, [bars]);

  const qrCells = useMemo(() => {
    if (!medication) return [];
    const size = 21;
    const seed = hashString(`${code}|${medication.batchNumber}|${medication.expiryDate}`);
    const isFinder = (r: number, c: number) =>
      (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);

    const finderFilled = (r: number, c: number) => {
      const lr = r >= size - 7 ? r - (size - 7) : r;
      const lc = c >= size - 7 ? c - (size - 7) : c;
      if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
      if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
      return false;
    };

    const cells: { r: number; c: number }[] = [];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (isFinder(r, c)) {
          if (finderFilled(r, c)) cells.push({ r, c });
        } else {
          const val = hashString(`${seed}-${r}-${c}`);
          if (val % 100 < 48) cells.push({ r, c });
        }
      }
    }
    return cells;
  }, [medication, code]);

  if (!medication) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Étiquette code-barres et QR"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[#E3EAE6] bg-white shadow-2xl dark:border-[#1E3B37] dark:bg-[#0D1E1C]">
        <div className="flex items-center justify-between border-b border-[#E3EAE6] px-6 py-4 dark:border-[#1E3B37]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#052E2B] text-[#D9F976]">
              <QrCode className="h-4.5 w-4.5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-[#0E2421] dark:text-[#ECF4F2]">
                Code-barres &amp; QR de lot
              </h3>
              <p className="text-xs text-[#5E7470] dark:text-[#8FB0AA]">
                Traçabilité interne d’officine
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#5E7470] transition hover:bg-[#F2F6F4] dark:text-[#8FB0AA] dark:hover:bg-[#152D2A]"
            aria-label="Fermer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <div className="rounded-2xl border border-[#E3EAE6] bg-[#F8FAF9] p-5 dark:border-[#1E3B37] dark:bg-[#091514]">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#5E7470] dark:text-[#8FB0AA]">
              {pharmacyName || 'NokaPharma Officine'}
            </p>
            <p className="mt-1 text-lg font-bold text-[#0E2421] dark:text-[#ECF4F2]">
              {medication.name}
            </p>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-[#4C6460] dark:text-[#9BB9B3]">
              <span className="font-mono font-semibold">Lot : {medication.batchNumber}</span>
              <span>Exp. : {formatShortDate(medication.expiryDate)}</span>
              <span>Dosage : {medication.dosage}</span>
            </div>

            <div className="mt-5 grid grid-cols-1 items-center gap-4 sm:grid-cols-[1fr_116px]">
              <div className="flex flex-col items-center rounded-xl border border-[#E3EAE6] bg-white p-3">
                <svg
                  viewBox={`0 0 ${barcodeTotalWidth} 64`}
                  className="h-14 w-full"
                  role="img"
                  aria-label={`Code-barres ${code}`}
                >
                  <rect width={barcodeTotalWidth} height="64" fill="#FFFFFF" />
                  {bars.map((bar, idx) => (
                    <rect
                      key={`${bar.x}-${idx}`}
                      x={bar.x}
                      y={6}
                      width={bar.w}
                      height={48}
                      fill="#052E2B"
                    />
                  ))}
                </svg>
                <span className="mt-1 font-mono text-xs font-semibold tracking-widest text-[#052E2B]">
                  {code}
                </span>
              </div>

              <div className="mx-auto flex flex-col items-center rounded-xl border border-[#E3EAE6] bg-white p-2.5">
                <svg
                  viewBox="0 0 21 21"
                  className="h-24 w-24"
                  role="img"
                  aria-label={`QR code lot ${medication.batchNumber}`}
                >
                  <rect width="21" height="21" fill="#FFFFFF" />
                  {qrCells.map((cell) => (
                    <rect
                      key={`${cell.r}-${cell.c}`}
                      x={cell.c}
                      y={cell.r}
                      width="1"
                      height="1"
                      fill="#052E2B"
                    />
                  ))}
                </svg>
                <span className="mt-1 font-mono text-[10px] font-medium text-[#5E7470]">
                  {medication.batchNumber}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-[#DCE5E1] px-4 py-2 text-sm font-semibold text-[#334B47] transition hover:bg-[#F2F6F4] dark:border-[#244440] dark:text-[#C8DBD7] dark:hover:bg-[#152D2A]"
            >
              Fermer
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-full bg-[#D9F976] px-5 py-2 text-sm font-bold text-[#052E2B] transition hover:bg-[#CCF25A]"
            >
              <Printer className="h-4 w-4" />
              Imprimer l’étiquette
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
