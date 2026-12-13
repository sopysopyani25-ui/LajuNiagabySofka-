import { ChefHat, Layers, Store } from 'lucide-react';
import type { BusinessMode } from '../types';

export interface BusinessModeOption {
  id: BusinessMode;
  title: string;
  shortLabel: string;
  description: string;
}

export const BUSINESS_MODE_OPTIONS: BusinessModeOption[] = [
  {
    id: 'retail',
    title: 'Mode Retail / Dagang Biasa',
    shortLabel: 'Retail / Dagang',
    description:
      'Ringkas untuk warung, kelontong, dan toko barang jadi. Hanya menampilkan produk beli-jual sederhana tanpa menu Bahan Baku atau Produksi.',
  },
  {
    id: 'culinary_production',
    title: 'Mode Kuliner & Produksi',
    shortLabel: 'Kuliner & Produksi',
    description:
      'Mengaktifkan tab Bahan Baku, Kalkulator Resep HPP Otomatis (Racikan Dadakan & Batch), dan fitur Catat Produksi.',
  },
  {
    id: 'hybrid',
    title: 'Mode Lengkap / Hybrid',
    shortLabel: 'Lengkap / Hybrid',
    description:
      'Menggabungkan dagang barang jadi dan produksi sendiri. Cocok untuk usaha yang menjual barang titipan sekaligus produk racikan.',
  },
];

export function getBusinessModeLabel(mode: BusinessMode): string {
  return (
    BUSINESS_MODE_OPTIONS.find((m) => m.id === mode)?.shortLabel ??
    'Lengkap / Hybrid'
  );
}

interface BusinessModeSelectorProps {
  value: BusinessMode;
  onChange: (mode: BusinessMode) => void;
  compact?: boolean;
}

export function BusinessModeSelector({
  value,
  onChange,
  compact = false,
}: BusinessModeSelectorProps) {
  return (
    <div className="space-y-2.5">
      {BUSINESS_MODE_OPTIONS.map((opt) => {
        const active = value === opt.id;
        const Icon =
          opt.id === 'retail'
            ? Store
            : opt.id === 'culinary_production'
            ? ChefHat
            : Layers;

        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            aria-pressed={active}
            className={`w-full text-left rounded-xl border transition-colors flex items-start gap-3 ${
              compact ? 'p-3' : 'p-3.5'
            } ${
              active
                ? 'bg-teal-50/70 border-[#0F766E] ring-1 ring-[#0F766E]'
                : 'bg-white border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                active
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`text-xs sm:text-sm font-semibold ${
                    active ? 'text-[#0F766E]' : 'text-slate-900'
                  }`}
                >
                  {opt.title}
                </p>
                <span
                  className={`text-[11px] font-semibold shrink-0 ${
                    active ? 'text-[#0F766E]' : 'text-slate-400'
                  }`}
                >
                  {active ? 'Aktif' : 'Pilih'}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {opt.description}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
