import { useEffect, useMemo, useState } from 'react';
import {
  BadgeDollarSign,
  Download,
  FileSpreadsheet,
  PackageCheck,
  Plus,
  Printer,
  ShoppingCart,
  Store,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { formatRupiah } from '../firebase';
import type {
  BusinessMode,
  ExpenseCategory,
  PosTransaction,
  StoreExpense,
  StoreProduct,
  StoreProduction,
  StoreProfile,
  StorePurchase,
} from '../types';
import { expenseCategoryLabel } from './PurchasesView';
import { SalesTrendChart } from './SalesTrendChart';
import { BusinessModeSelector } from './BusinessModeSelector';
import {
  formatUnitCostRupiah,
  getEffectiveBusinessMode,
  isProductionFeatureEnabled,
  isRawMaterial,
} from '../utils/recipeMath';

interface FinancialReportsViewProps {
  profile: StoreProfile;
  products: StoreProduct[];
  transactions: PosTransaction[];
  purchases: StorePurchase[];
  expenses: StoreExpense[];
  productions: StoreProduction[];
  onUpdateStoreProfile: (
    newStoreName: string,
    newBusinessMode: BusinessMode
  ) => Promise<void>;
  onGoToCashier: () => void;
}

type PeriodPreset = 'today' | '7d' | 'month' | 'all' | 'custom';
type ReportSubTab = 'laba_rugi' | 'arus_kas' | 'valuasi_stok' | 'rekap_toko';

function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTxDateStr(tx: PosTransaction): string {
  const ts = tx.createdAt as { toDate?: () => Date } | undefined;
  if (ts && typeof ts.toDate === 'function') {
    return toLocalYmd(ts.toDate());
  }
  return toLocalYmd(new Date());
}

function sanitizeCsvCell(value: string | number): string {
  const str = String(value);
  const needsQuoteNeutralize = /^[=+\-@\t\r]/.test(str);
  const safe = needsQuoteNeutralize ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function FinancialReportsView({
  profile,
  products,
  transactions,
  purchases,
  expenses,
  productions,
  onUpdateStoreProfile,
  onGoToCashier,
}: FinancialReportsViewProps) {
  const [period, setPeriod] = useState<PeriodPreset>('month');
  const [customStart, setCustomStart] = useState(() => {
    const now = new Date();
    return toLocalYmd(new Date(now.getFullYear(), now.getMonth(), 1));
  });
  const [customEnd, setCustomEnd] = useState(() => toLocalYmd(new Date()));
  const [reportTab, setReportTab] = useState<ReportSubTab>('laba_rugi');

  const businessMode = getEffectiveBusinessMode(profile);
  const productionEnabled = isProductionFeatureEnabled(businessMode);

  // Store profile form inside Rekap & Toko
  const [editStoreName, setEditStoreName] = useState(profile.storeName);
  const [editBusinessMode, setEditBusinessMode] = useState<BusinessMode>(businessMode);
  const [savingStore, setSavingStore] = useState(false);
  const [storeSavedMsg, setStoreSavedMsg] = useState<string | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);

  useEffect(() => {
    setEditStoreName(profile.storeName);
    setEditBusinessMode(getEffectiveBusinessMode(profile));
  }, [profile]);

  const dateBounds = useMemo(() => {
    const today = new Date();
    const todayYmd = toLocalYmd(today);

    if (period === 'today') {
      return { start: todayYmd, end: todayYmd, label: `Hari Ini (${todayYmd})` };
    }
    if (period === '7d') {
      const startObj = new Date(today);
      startObj.setDate(today.getDate() - 6);
      const start = toLocalYmd(startObj);
      return { start, end: todayYmd, label: `7 Hari Terakhir (${start} s/d ${todayYmd})` };
    }
    if (period === 'month') {
      const start = toLocalYmd(new Date(today.getFullYear(), today.getMonth(), 1));
      return { start, end: todayYmd, label: `Bulan Ini (${start} s/d ${todayYmd})` };
    }
    if (period === 'custom') {
      const s = customStart || '1970-01-01';
      const e = customEnd || '2099-12-31';
      return { start: s, end: e, label: `${s} s/d ${e}` };
    }
    return { start: '1970-01-01', end: '2099-12-31', label: 'Semua Periode' };
  }, [period, customStart, customEnd]);

  const inRange = (ymd: string) =>
    ymd >= dateBounds.start && ymd <= dateBounds.end;

  const filteredTx = useMemo(
    () => transactions.filter((tx) => inRange(getTxDateStr(tx))),
    [transactions, dateBounds]
  );

  const filteredPurchases = useMemo(
    () => purchases.filter((pur) => inRange(pur.purchaseDate)),
    [purchases, dateBounds]
  );

  const filteredExpenses = useMemo(
    () => expenses.filter((exp) => inRange(exp.expenseDate)),
    [expenses, dateBounds]
  );

  // Lookup product fallback costPrice for legacy transactions missing unitCost/totalCogs
  const productMap = useMemo(() => {
    const map = new Map<string, StoreProduct>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const txWithComputedCogs = useMemo(() => {
    return filteredTx.map((tx) => {
      const fallbackCogs = tx.items.reduce((sum, item) => {
        if (typeof item.cogsSubtotal === 'number') return sum + item.cogsSubtotal;
        const prod = productMap.get(item.productId);
        const unitCost = item.unitCost ?? prod?.costPrice ?? 0;
        return sum + unitCost * item.quantity;
      }, 0);

      const cogs = typeof tx.totalCogs === 'number' ? tx.totalCogs : fallbackCogs;
      const grossProfit =
        typeof tx.grossProfit === 'number' ? tx.grossProfit : tx.totalAmount - cogs;

      return {
        tx,
        cogs,
        grossProfit,
        dateStr: getTxDateStr(tx),
      };
    });
  }, [filteredTx, productMap]);

  // 1. Laba Rugi (Income Statement)
  const incomeStatement = useMemo(() => {
    const revenue = txWithComputedCogs.reduce((s, r) => s + r.tx.totalAmount, 0);
    const totalCogs = txWithComputedCogs.reduce((s, r) => s + r.cogs, 0);
    const grossProfit = revenue - totalCogs;
    const grossMarginPct = revenue > 0 ? (grossProfit / revenue) * 100 : 0;

    const expenseByCat = new Map<ExpenseCategory, number>();
    let totalExpenses = 0;
    for (const exp of filteredExpenses) {
      totalExpenses += exp.amount;
      expenseByCat.set(exp.category, (expenseByCat.get(exp.category) ?? 0) + exp.amount);
    }

    const netProfit = grossProfit - totalExpenses;
    const netMarginPct = revenue > 0 ? (netProfit / revenue) * 100 : 0;

    return {
      revenue,
      totalCogs,
      grossProfit,
      grossMarginPct,
      expenseByCat: Array.from(expenseByCat.entries()),
      totalExpenses,
      netProfit,
      netMarginPct,
    };
  }, [txWithComputedCogs, filteredExpenses]);

  // 2. Arus Kas (Cash Flow)
  const cashFlow = useMemo(() => {
    let salesTunai = 0;
    let salesQris = 0;
    let salesTransfer = 0;

    for (const tx of filteredTx) {
      if (tx.paymentMethod === 'tunai') salesTunai += tx.totalAmount;
      else if (tx.paymentMethod === 'qris') salesQris += tx.totalAmount;
      else salesTransfer += tx.totalAmount;
    }
    const totalCashIn = salesTunai + salesQris + salesTransfer;

    let purchaseTunai = 0;
    let purchaseTransfer = 0;
    let totalPurchasesAll = 0;
    let unpaidTempoPeriod = 0;

    for (const pur of filteredPurchases) {
      totalPurchasesAll += pur.totalAmount;
      if (pur.paymentStatus === 'lunas') {
        if (pur.paymentMethod === 'tunai') purchaseTunai += pur.totalAmount;
        else purchaseTransfer += pur.totalAmount;
      } else {
        unpaidTempoPeriod += pur.totalAmount;
      }
    }

    const expenseOut = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const totalCashOut = purchaseTunai + purchaseTransfer + expenseOut;
    const netCashFlow = totalCashIn - totalCashOut;

    // Total outstanding debt across all time so owner never forgets unpaid invoices
    const totalAllUnpaidTempo = purchases
      .filter((p) => p.paymentStatus === 'belum_lunas')
      .reduce((s, p) => s + p.totalAmount, 0);

    return {
      salesTunai,
      salesQris,
      salesTransfer,
      totalCashIn,
      purchaseTunai,
      purchaseTransfer,
      totalPurchasesAll,
      unpaidTempoPeriod,
      expenseOut,
      totalCashOut,
      netCashFlow,
      totalAllUnpaidTempo,
    };
  }, [filteredTx, filteredPurchases, filteredExpenses, purchases]);

  const filteredProductions = useMemo(
    () => productions.filter((pr) => inRange(pr.productionDate)),
    [productions, dateBounds]
  );

  // 3. Inventory Valuation & COGS (separated cleanly across Finished Goods & Raw Materials)
  const inventoryValuation = useMemo(() => {
    let finishedCostValue = 0;
    let totalRetailValue = 0;
    let rawMaterialCostValue = 0;

    const rows = products.map((p) => {
      const raw = isRawMaterial(p);
      const cost = p.costPrice ?? 0;
      const stockCost = Math.round(p.stock * cost);
      const stockRetail = raw ? 0 : Math.round(p.stock * p.price);
      const unitMargin = raw ? 0 : p.price - cost;
      const marginPct = !raw && p.price > 0 ? (unitMargin / p.price) * 100 : 0;

      if (raw) {
        rawMaterialCostValue += stockCost;
      } else {
        finishedCostValue += stockCost;
        totalRetailValue += stockRetail;
      }

      return {
        product: p,
        isRaw: raw,
        cost,
        stockCost,
        stockRetail,
        unitMargin,
        marginPct,
      };
    });

    return {
      finishedCostValue,
      rawMaterialCostValue,
      totalCostValue: finishedCostValue + rawMaterialCostValue,
      totalRetailValue,
      potentialGrossProfit: totalRetailValue - finishedCostValue,
      rows,
    };
  }, [products]);

  // 4. Product Sales & Supplier Recaps
  const productSalesRecap = useMemo(() => {
    const map = new Map<
      string,
      { name: string; unit: string; qty: number; revenue: number; cogs: number; profit: number }
    >();

    for (const row of txWithComputedCogs) {
      for (const item of row.tx.items) {
        const prod = productMap.get(item.productId);
        const itemCogs =
          typeof item.cogsSubtotal === 'number'
            ? item.cogsSubtotal
            : (item.unitCost ?? prod?.costPrice ?? 0) * item.quantity;
        const prev = map.get(item.productId);
        if (prev) {
          prev.qty += item.quantity;
          prev.revenue += item.subtotal;
          prev.cogs += itemCogs;
          prev.profit += item.subtotal - itemCogs;
        } else {
          map.set(item.productId, {
            name: item.name,
            unit: item.unit,
            qty: item.quantity,
            revenue: item.subtotal,
            cogs: itemCogs,
            profit: item.subtotal - itemCogs,
          });
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [txWithComputedCogs, productMap]);

  const supplierRecap = useMemo(() => {
    const map = new Map<
      string,
      { supplier: string; count: number; totalAmount: number; unpaid: number }
    >();
    for (const pur of filteredPurchases) {
      const key = pur.supplierName.trim();
      const prev = map.get(key);
      const unpaid = pur.paymentStatus === 'belum_lunas' ? pur.totalAmount : 0;
      if (prev) {
        prev.count += 1;
        prev.totalAmount += pur.totalAmount;
        prev.unpaid += unpaid;
      } else {
        map.set(key, {
          supplier: key,
          count: 1,
          totalAmount: pur.totalAmount,
          unpaid,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  }, [filteredPurchases]);

  const handleExportCsv = () => {
    const lines: string[] = [];
    const pushRow = (cols: (string | number)[]) => {
      lines.push(cols.map(sanitizeCsvCell).join(','));
    };

    pushRow(['LAPORAN KEUANGAN', profile.storeName, dateBounds.label]);
    lines.push('');

    pushRow(['RINGKASAN LABA RUGI', 'Nominal (Rp)']);
    pushRow(['Pendapatan Kotor (Omzet)', incomeStatement.revenue]);
    pushRow(['Harga Pokok Penjualan (HPP Otomatis)', incomeStatement.totalCogs]);
    pushRow(['Laba Kotor', incomeStatement.grossProfit]);
    pushRow(['Total Biaya Operasional', incomeStatement.totalExpenses]);
    pushRow(['Laba Bersih', incomeStatement.netProfit]);
    lines.push('');

    pushRow(['VALUASI PERSEDIAAN & HPP PRODUK']);
    pushRow(['Nama Item', 'Jenis', 'Stok', 'Satuan', 'HPP Rata-rata', 'Harga Jual', 'Nilai Aset HPP']);
    for (const r of inventoryValuation.rows) {
      pushRow([
        r.product.name,
        r.isRaw ? 'Bahan Baku' : 'Produk Siap Jual',
        r.product.stock,
        r.product.unit,
        r.cost,
        r.isRaw ? 0 : r.product.price,
        r.stockCost,
      ]);
    }
    lines.push('');

    pushRow(['REKAP PENJUALAN PER PRODUK']);
    pushRow(['Produk', 'Qty Terjual', 'Satuan', 'Omzet', 'HPP', 'Laba Kotor']);
    for (const p of productSalesRecap) {
      pushRow([p.name, p.qty, p.unit, p.revenue, p.cogs, p.profit]);
    }

    const csvContent = '\uFEFF' + lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `laporan-${profile.storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${toLocalYmd(new Date())}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleStoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStoreError(null);
    setStoreSavedMsg(null);
    const clean = editStoreName.trim();
    if (clean.length < 2 || clean.length > 80) {
      setStoreError('Nama toko harus antara 2 hingga 80 karakter.');
      return;
    }
    setSavingStore(true);
    try {
      await onUpdateStoreProfile(clean, editBusinessMode);
      setStoreSavedMsg('Profil toko & mode usaha berhasil diperbarui.');
      setTimeout(() => setStoreSavedMsg(null), 2500);
    } catch (err) {
      setStoreError(err instanceof Error ? err.message : 'Gagal memperbarui profil toko.');
    } finally {
      setSavingStore(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Period Filter & Export Header */}
      <section className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900">
              Laporan &amp; Analitik Keuangan
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Periode aktif: {dateBounds.label} · {filteredTx.length} penjualan ·{' '}
              {filteredPurchases.length} pembelian
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[42px] px-4 text-xs font-semibold text-[#0F766E] bg-teal-50 border border-teal-200/80 rounded-xl hover:bg-teal-100 transition-colors inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Unduh CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[42px] px-4 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors inline-flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak</span>
            </button>
          </div>
        </div>

        {/* Period Presets */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100 print:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'today', label: 'Hari Ini' },
                { id: '7d', label: '7 Hari' },
                { id: 'month', label: 'Bulan Ini' },
                { id: 'all', label: 'Semua' },
                { id: 'custom', label: 'Pilih Tanggal' },
              ] as { id: PeriodPreset; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`min-h-[38px] px-3.5 text-xs font-semibold rounded-xl border transition-colors ${
                  period === opt.id
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-2 text-xs">
              <input
                type="date"
                aria-label="Tanggal mulai"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="min-h-[38px] px-2.5 border border-slate-200 rounded-lg bg-white"
              />
              <span className="text-slate-400">s/d</span>
              <input
                type="date"
                aria-label="Tanggal selesai"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="min-h-[38px] px-2.5 border border-slate-200 rounded-lg bg-white"
              />
            </div>
          )}
        </div>
      </section>

      {/* Top Financial KPI Summary with Circular Icons */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-full bg-emerald-50 text-[#0F766E] flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">Omzet Penjualan</p>
            <p className="font-display text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5 truncate">
              {formatRupiah(incomeStatement.revenue)}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <PackageCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">HPP Otomatis (COGS)</p>
            <p className="font-display text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5 truncate">
              {formatRupiah(incomeStatement.totalCogs)}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">
              Laba Kotor ({incomeStatement.grossMarginPct.toFixed(1)}%)
            </p>
            <p className="font-display text-xl sm:text-2xl font-bold text-[#0F766E] tabular-nums mt-0.5 truncate">
              {formatRupiah(incomeStatement.grossProfit)}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex items-center gap-3.5">
          <div
            className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
              incomeStatement.netProfit >= 0
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-rose-50 text-rose-600'
            }`}
          >
            <BadgeDollarSign className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500">
              Laba Bersih ({incomeStatement.netMarginPct.toFixed(1)}%)
            </p>
            <p
              className={`font-display text-xl sm:text-2xl font-bold tabular-nums mt-0.5 truncate ${
                incomeStatement.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatRupiah(incomeStatement.netProfit)}
            </p>
          </div>
        </div>
      </section>

      {/* 7-Day Sales Trend Bar Chart (Recharts) */}
      <SalesTrendChart
        transactions={transactions}
        products={products}
        onStartTransaction={onGoToCashier}
      />

      {/* Report Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-200/70 rounded-xl w-fit max-w-full overflow-x-auto print:hidden">
        <button
          type="button"
          onClick={() => setReportTab('laba_rugi')}
          className={`min-h-[40px] px-3.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            reportTab === 'laba_rugi'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5" />
          <span>Laba Rugi</span>
        </button>
        <button
          type="button"
          onClick={() => setReportTab('arus_kas')}
          className={`min-h-[40px] px-3.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            reportTab === 'arus_kas'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>Arus Kas</span>
        </button>
        <button
          type="button"
          onClick={() => setReportTab('valuasi_stok')}
          className={`min-h-[40px] px-3.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            reportTab === 'valuasi_stok'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <PackageCheck className="w-3.5 h-3.5" />
          <span>Valuasi Stok &amp; HPP</span>
        </button>
        <button
          type="button"
          onClick={() => setReportTab('rekap_toko')}
          className={`min-h-[40px] px-3.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            reportTab === 'rekap_toko'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Rekap &amp; Profil Toko</span>
        </button>
      </div>

      {/* REPORT 1: LABA RUGI (INCOME STATEMENT) */}
      {reportTab === 'laba_rugi' && (
        <section className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Laporan Laba Rugi
            </h3>
            <p className="text-xs text-slate-500">
              HPP dihitung otomatis dari harga pokok rata-rata tertimbang saat transaksi terjadi.
            </p>
          </div>

          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-3 flex items-center justify-between gap-4">
              <span className="font-medium text-slate-700">
                Pendapatan Kotor (Penjualan Kasir)
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {formatRupiah(incomeStatement.revenue)}
              </span>
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <span className="text-slate-600">
                (-) Harga Pokok Penjualan (HPP Otomatis)
              </span>
              <span className="font-medium text-red-700 tabular-nums">
                ({formatRupiah(incomeStatement.totalCogs)})
              </span>
            </div>

            <div className="py-3.5 bg-slate-50 px-3 rounded-xl flex items-center justify-between gap-4">
              <div>
                <span className="font-semibold text-slate-900">Laba Kotor (Gross Profit)</span>
                <p className="text-xs text-slate-500">
                  Margin Laba Kotor: {incomeStatement.grossMarginPct.toFixed(1)}%
                </p>
              </div>
              <span className="text-base font-bold text-teal-800 tabular-nums">
                {formatRupiah(incomeStatement.grossProfit)}
              </span>
            </div>

            <div className="py-3 space-y-2">
              <div className="flex items-center justify-between gap-4">
                <span className="font-medium text-slate-700">(-) Beban Operasional</span>
                <span className="font-medium text-red-700 tabular-nums">
                  ({formatRupiah(incomeStatement.totalExpenses)})
                </span>
              </div>

              {incomeStatement.expenseByCat.length === 0 ? (
                <p className="text-xs text-slate-400 pl-4">
                  Tidak ada beban operasional tercatat pada periode ini.
                </p>
              ) : (
                <div className="pl-4 space-y-1.5">
                  {incomeStatement.expenseByCat.map(([cat, amount]) => (
                    <div
                      key={cat}
                      className="flex items-center justify-between text-xs text-slate-600"
                    >
                      <span>{expenseCategoryLabel(cat)}</span>
                      <span className="tabular-nums">{formatRupiah(amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 flex items-center justify-between gap-4">
              <div>
                <span className="font-display text-base font-bold text-slate-900">
                  Laba Bersih (Net Profit)
                </span>
                <p className="text-xs text-slate-500">
                  Net Profit Margin: {incomeStatement.netMarginPct.toFixed(1)}%
                </p>
              </div>
              <span
                className={`font-display text-xl font-bold tabular-nums ${
                  incomeStatement.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatRupiah(incomeStatement.netProfit)}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* REPORT 2: ARUS KAS (CASH FLOW) */}
      {reportTab === 'arus_kas' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Laporan Arus Kas (Cash Flow)
            </h3>

            <div className="divide-y divide-slate-100 text-sm">
              <div className="py-3 space-y-2">
                <div className="flex items-center justify-between font-semibold text-[#0F766E]">
                  <span>Kas Masuk (Penjualan Lunas)</span>
                  <span className="tabular-nums">{formatRupiah(cashFlow.totalCashIn)}</span>
                </div>
                <div className="pl-4 space-y-1 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Pembayaran Tunai</span>
                    <span className="tabular-nums">{formatRupiah(cashFlow.salesTunai)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Pembayaran QRIS</span>
                    <span className="tabular-nums">{formatRupiah(cashFlow.salesQris)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Transfer Bank</span>
                    <span className="tabular-nums">{formatRupiah(cashFlow.salesTransfer)}</span>
                  </div>
                </div>
              </div>

              <div className="py-3 space-y-2">
                <div className="flex items-center justify-between font-semibold text-red-700">
                  <span>Kas Keluar (Belanja Stok Lunas &amp; Beban)</span>
                  <span className="tabular-nums">({formatRupiah(cashFlow.totalCashOut)})</span>
                </div>
                <div className="pl-4 space-y-1 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Kulakan / Beli Barang (Tunai)</span>
                    <span className="tabular-nums">{formatRupiah(cashFlow.purchaseTunai)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Kulakan / Beli Barang (Transfer)</span>
                    <span className="tabular-nums">{formatRupiah(cashFlow.purchaseTransfer)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Biaya Operasional</span>
                    <span className="tabular-nums">{formatRupiah(cashFlow.expenseOut)}</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 flex items-center justify-between">
                <span className="font-display text-base font-bold text-slate-900">
                  Arus Kas Bersih Periode Ini
                </span>
                <span
                  className={`font-display text-xl font-bold tabular-nums ${
                    cashFlow.netCashFlow >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {formatRupiah(cashFlow.netCashFlow)}
                </span>
              </div>
            </div>
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Posisi Pembelian &amp; Utang Tempo
            </h3>
            <div className="space-y-3 text-sm">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex justify-between items-center">
                <span className="text-xs text-slate-600">Total Pembelian Periode Ini</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatRupiah(cashFlow.totalPurchasesAll)}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex justify-between items-center">
                <div>
                  <p className="text-xs font-semibold text-amber-900">
                    Total Utang Tempo Belum Lunas
                  </p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Lunasi pada tab Pembelian saat dibayar ke supplier.
                  </p>
                </div>
                <span className="font-bold text-amber-900 tabular-nums shrink-0 ml-2">
                  {formatRupiah(cashFlow.totalAllUnpaidTempo)}
                </span>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* REPORT 3: VALUASI PERSEDIAAN & HPP */}
      {reportTab === 'valuasi_stok' && (
        <section className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500">
                {productionEnabled
                  ? 'Nilai Aset Produk Jadi & Bahan Baku'
                  : 'Nilai Aset Persediaan (HPP)'}
              </p>
              <p className="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">
                {formatRupiah(inventoryValuation.totalCostValue)}
              </p>
              {productionEnabled && (
                <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                  Bahan Baku: {formatRupiah(inventoryValuation.rawMaterialCostValue)}
                </p>
              )}
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-xs text-slate-500">Potensi Omzet Produk Jadi</p>
              <p className="font-display text-xl font-bold text-slate-900 tabular-nums mt-1">
                {formatRupiah(inventoryValuation.totalRetailValue)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-teal-50 border border-teal-200">
              <p className="text-xs text-teal-800">Potensi Laba Kotor Persediaan</p>
              <p className="font-display text-xl font-bold text-teal-900 tabular-nums mt-1">
                {formatRupiah(inventoryValuation.potentialGrossProfit)}
              </p>
            </div>
          </div>

          {inventoryValuation.rows.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              Belum ada produk atau bahan baku terdaftar.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-3 pr-4 font-semibold">Item</th>
                    <th className="py-3 px-3 font-semibold text-right">Stok</th>
                    <th className="py-3 px-3 font-semibold text-right">HPP / Modal</th>
                    <th className="py-3 px-3 font-semibold text-right">Harga Jual</th>
                    <th className="py-3 px-3 font-semibold text-right">Margin/Unit</th>
                    <th className="py-3 pl-3 font-semibold text-right">Nilai Aset HPP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {inventoryValuation.rows.map((r) => (
                    <tr key={r.product.id}>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-slate-900">{r.product.name}</p>
                        <p className="text-xs text-slate-500">
                          {r.isRaw ? 'Bahan Baku' : 'Produk Siap Jual'} · {r.product.category}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                        {r.product.stock} {r.product.unit}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                        {formatUnitCostRupiah(r.cost)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                        {r.isRaw ? '—' : formatRupiah(r.product.price)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right tabular-nums whitespace-nowrap font-medium ${
                          r.isRaw
                            ? 'text-slate-400'
                            : r.unitMargin >= 0
                            ? 'text-[#0F766E]'
                            : 'text-red-700'
                        }`}
                      >
                        {r.isRaw
                          ? '—'
                          : `${formatRupiah(r.unitMargin)} (${r.marginPct.toFixed(0)}%)`}
                      </td>
                      <td className="py-3 pl-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatRupiah(r.stockCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* REPORT 4: REKAP PENJUALAN, PEMBELIAN & PROFIL TOKO */}
      {reportTab === 'rekap_toko' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Rekap Penjualan per Produk */}
            <section className="lg:col-span-7 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Rekap Penjualan per Produk ({productSalesRecap.length})
              </h3>
              {productSalesRecap.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center mx-auto">
                    <ShoppingCart className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-medium text-slate-700">
                    Belum ada penjualan pada periode ini
                  </p>
                  <button
                    type="button"
                    onClick={onGoToCashier}
                    className="min-h-[42px] px-4 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Mulai Transaksi Kasir</span>
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500">
                        <th className="py-2.5 pr-3 font-semibold">Produk</th>
                        <th className="py-2.5 px-2 font-semibold text-right">Terjual</th>
                        <th className="py-2.5 px-2 font-semibold text-right">Omzet</th>
                        <th className="py-2.5 px-2 font-semibold text-right">HPP</th>
                        <th className="py-2.5 pl-2 font-semibold text-right">Laba Kotor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {productSalesRecap.map((item, idx) => (
                        <tr key={idx}>
                          <td className="py-2.5 pr-3 font-medium text-slate-900">
                            {item.name}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                            {item.qty} {item.unit}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                            {formatRupiah(item.revenue)}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums text-slate-600 whitespace-nowrap">
                            {formatRupiah(item.cogs)}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-semibold text-[#0F766E] tabular-nums whitespace-nowrap">
                            {formatRupiah(item.profit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Rekap Pembelian per Pemasok */}
            <section className="lg:col-span-5 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Rekap Pembelian per Pemasok ({supplierRecap.length})
              </h3>
              {supplierRecap.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  Belum ada pembelian tercatat pada periode ini.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {supplierRecap.map((sup) => (
                    <div
                      key={sup.supplier}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{sup.supplier}</p>
                        <p className="text-xs text-slate-500">
                          {sup.count} faktur pembelian
                          {sup.unpaid > 0
                            ? ` · Sisa tempo ${formatRupiah(sup.unpaid)}`
                            : ' · Lunas'}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatRupiah(sup.totalAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Riwayat Transaksi Kasir */}
            <section className="lg:col-span-7 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Riwayat Transaksi Penjualan ({txWithComputedCogs.length})
              </h3>
              {txWithComputedCogs.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center mx-auto">
                    <ShoppingCart className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-900">
                      Belum ada transaksi kasir tercatat
                    </p>
                    <p className="text-xs text-slate-500">
                      Catat penjualan pertama Anda untuk melihat histori dan profit otomatis.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onGoToCashier}
                    className="min-h-[42px] px-4 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Mulai Transaksi Kasir</span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto pr-1">
                  {txWithComputedCogs.map(({ tx, cogs, grossProfit, dateStr }) => (
                    <div
                      key={tx.id}
                      className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4"
                    >
                      <div>
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          #{tx.receiptNumber} · {dateStr} · {tx.paymentMethod.toUpperCase()}
                        </p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {tx.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums mt-1">
                          HPP: {formatRupiah(cogs)} · Laba Kotor: {formatRupiah(grossProfit)}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-slate-900 tabular-nums shrink-0">
                        {formatRupiah(tx.totalAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Profil Toko Settings */}
            <section className="lg:col-span-5 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4 print:hidden">
              <div className="flex items-center gap-2">
                <Store className="w-5 h-5 text-[#0F766E]" />
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  Profil Toko
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                Akun: {profile.ownerEmail} · {profile.businessCategory || 'UMKM'}
              </p>

              {storeError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
                  {storeError}
                </div>
              )}

              {storeSavedMsg && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                  {storeSavedMsg}
                </div>
              )}

              <form onSubmit={handleStoreSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="report-edit-store-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Nama Toko
                  </label>
                  <input
                    id="report-edit-store-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={editStoreName}
                    onChange={(e) => setEditStoreName(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-2">
                    Pengaturan Mode Usaha
                  </p>
                  <BusinessModeSelector
                    value={editBusinessMode}
                    onChange={setEditBusinessMode}
                    compact
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingStore}
                  className="w-full sm:w-auto min-h-[44px] px-5 bg-[#0F766E] text-white text-xs font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 transition-colors"
                >
                  {savingStore ? 'Menyimpan...' : 'Simpan Profil & Mode Usaha'}
                </button>
              </form>
            </section>
          </div>

          {/* Riwayat Produksi Batch (hidden in pure Retail mode) */}
          {productionEnabled && (
            <section className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Riwayat Produksi Batch ({filteredProductions.length})
              </h3>
              {filteredProductions.length === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center">
                  Belum ada catatan produksi batch pada periode ini.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredProductions.map((pr) => (
                    <div
                      key={pr.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          #{pr.productionNumber} · {pr.productionDate}
                        </p>
                        <p className="text-sm font-semibold text-slate-800">
                          {pr.productName} (+{pr.quantityProduced} {pr.unit})
                        </p>
                        <p className="text-xs text-slate-500">
                          Bahan terpakai:{' '}
                          {pr.materialsUsed
                            .map((m) => `${m.quantityUsed} ${m.unit} ${m.materialName}`)
                            .join(', ')}
                        </p>
                      </div>
                      <div className="sm:text-right shrink-0">
                        <p className="text-sm font-bold text-[#0F766E] tabular-nums">
                          HPP: {formatRupiah(pr.unitHpp)} / {pr.unit}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          Total Biaya: {formatRupiah(pr.totalProductionCost)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
