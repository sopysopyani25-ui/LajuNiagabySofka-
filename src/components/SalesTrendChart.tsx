import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Plus, ShoppingCart } from 'lucide-react';
import { formatRupiah } from '../firebase';
import type { PosTransaction, StoreProduct } from '../types';

interface SalesTrendChartProps {
  transactions: PosTransaction[];
  products: StoreProduct[];
  onStartTransaction?: () => void;
  compact?: boolean;
}

function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDayShort(date: Date): string {
  return date.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric' });
}

function formatCompactRupiah(val: number): string {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}jt`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}rb`;
  return String(val);
}

export function SalesTrendChart({
  transactions,
  products,
  onStartTransaction,
  compact = false,
}: SalesTrendChartProps) {
  const productMap = useMemo(() => {
    const map = new Map<string, StoreProduct>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const { chartData, hasAnySales, total7Days } = useMemo(() => {
    const today = new Date();
    const buckets = new Map<
      string,
      { ymd: string; label: string; omzet: number; labaKotor: number; count: number }
    >();

    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const ymd = toLocalYmd(d);
      buckets.set(ymd, {
        ymd,
        label: formatDayShort(d),
        omzet: 0,
        labaKotor: 0,
        count: 0,
      });
    }

    for (const tx of transactions) {
      const ts = tx.createdAt as { toDate?: () => Date } | undefined;
      const dateObj =
        ts && typeof ts.toDate === 'function' ? ts.toDate() : new Date();
      const ymd = toLocalYmd(dateObj);
      const bucket = buckets.get(ymd);
      if (!bucket) continue;

      const fallbackCogs = tx.items.reduce((sum, item) => {
        if (typeof item.cogsSubtotal === 'number') return sum + item.cogsSubtotal;
        const prod = productMap.get(item.productId);
        return sum + (item.unitCost ?? prod?.costPrice ?? 0) * item.quantity;
      }, 0);
      const cogs = typeof tx.totalCogs === 'number' ? tx.totalCogs : fallbackCogs;
      const grossProfit =
        typeof tx.grossProfit === 'number' ? tx.grossProfit : tx.totalAmount - cogs;

      bucket.omzet += tx.totalAmount;
      bucket.labaKotor += Math.max(0, grossProfit);
      bucket.count += 1;
    }

    const rows = Array.from(buckets.values());
    const sum7 = rows.reduce((s, r) => s + r.omzet, 0);
    return {
      chartData: rows,
      hasAnySales: transactions.length > 0 && sum7 > 0,
      total7Days: sum7,
    };
  }, [transactions, productMap]);

  return (
    <section className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base sm:text-lg font-semibold text-slate-900">
            Tren Penjualan 7 Hari Terakhir
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Perbandingan omzet harian dan laba kotor otomatis (HPP)
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0F766E]" />
            Omzet
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />
            Laba Kotor
          </span>
        </div>
      </div>

      {!hasAnySales ? (
        <div className="py-8 px-4 rounded-xl bg-slate-50/80 border border-dashed border-slate-200 text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center mx-auto">
            {transactions.length === 0 ? (
              <ShoppingCart className="w-7 h-7" />
            ) : (
              <BarChart3 className="w-7 h-7" />
            )}
          </div>
          <div className="max-w-sm mx-auto space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              Belum ada data penjualan 7 hari terakhir
            </p>
            <p className="text-xs text-slate-500">
              Grafik batang omzet dan laba kotor akan otomatis terisi begitu transaksi kasir pertama Anda selesai.
            </p>
          </div>
          {onStartTransaction && (
            <button
              type="button"
              onClick={onStartTransaction}
              className="min-h-[44px] px-5 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>Mulai Transaksi Kasir</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 pb-1">
            <span>Akumulasi 7 hari terakhir</span>
            <span className="font-semibold text-[#0F766E] tabular-nums">
              {formatRupiah(total7Days)}
            </span>
          </div>
          <div className={compact ? 'h-56 w-full' : 'h-64 sm:h-72 w-full'}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatCompactRupiah}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '12px',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown, name: unknown) => [
                    formatRupiah(Number(value) || 0),
                    name === 'omzet' ? 'Omzet' : 'Laba Kotor',
                  ]}
                />
                <Bar
                  dataKey="omzet"
                  name="omzet"
                  fill="#0F766E"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                />
                <Bar
                  dataKey="labaKotor"
                  name="labaKotor"
                  fill="#34D399"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
}
