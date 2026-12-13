import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Layers,
  PackagePlus,
  Plus,
  Receipt,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  formatRupiah,
  mapDatabaseErrorMessage,
} from '../firebase';
import type {
  BusinessMode,
  ExpenseCategory,
  PosPaymentMethod,
  PurchaseLineItem,
  PurchasePaymentMethod,
  StoreExpense,
  StoreProduct,
  StorePurchase,
} from '../types';
import {
  computeRecipeBreakdown,
  formatUnitCostRupiah,
  isOnSaleRecipeProduct,
  isProductionFeatureEnabled,
  isRawMaterial,
  roundQty,
  roundUnitCost,
} from '../utils/recipeMath';

interface PurchasesViewProps {
  userId: string;
  businessMode?: BusinessMode;
  products: StoreProduct[];
  purchases: StorePurchase[];
  expenses: StoreExpense[];
}

type PurchaseScope = 'finished_product' | 'raw_material' | 'all';

interface DraftPurchaseRow {
  productId: string;
  quantity: number;
  lineTotal: number;
}

const EXPENSE_CATEGORIES: { id: ExpenseCategory; label: string }[] = [
  { id: 'listrik_air', label: 'Listrik, Air & Internet' },
  { id: 'sewa', label: 'Sewa Tempat' },
  { id: 'gaji', label: 'Gaji & Upah Karyawan' },
  { id: 'kemasan', label: 'Kemasan & Perlengkapan' },
  { id: 'transport', label: 'Transportasi & Ongkir' },
  { id: 'promosi', label: 'Promosi & Iklan' },
  { id: 'lainnya', label: 'Biaya Lainnya' },
];

export function expenseCategoryLabel(cat: ExpenseCategory): string {
  return EXPENSE_CATEGORIES.find((c) => c.id === cat)?.label ?? cat;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PurchasesView({
  userId,
  businessMode = 'hybrid',
  products,
  purchases,
  expenses,
}: PurchasesViewProps) {
  const productionEnabled = isProductionFeatureEnabled(businessMode);

  const [subTab, setSubTab] = useState<'pembelian' | 'beban'>('pembelian');
  const [purchaseScope, setPurchaseScope] = useState<PurchaseScope>(() =>
    businessMode === 'culinary_production' ? 'raw_material' : 'finished_product'
  );

  useEffect(() => {
    if (!productionEnabled) {
      setPurchaseScope('finished_product');
    } else if (businessMode === 'culinary_production' && purchaseScope === 'all') {
      setPurchaseScope('raw_material');
    }
  }, [productionEnabled, businessMode, purchaseScope]);

  // Purchase form state
  const [supplierName, setSupplierName] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayStr);
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentMethod>('tunai');
  const [additionalCost, setAdditionalCost] = useState('0');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<DraftPurchaseRow[]>([]);
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [purchaseSuccess, setPurchaseSuccess] = useState<string | null>(null);
  const [settlingId, setSettlingId] = useState<string | null>(null);

  // Expense form state
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('listrik_air');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayStr);
  const [expMethod, setExpMethod] = useState<PosPaymentMethod>('tunai');
  const [savingExp, setSavingExp] = useState(false);
  const [expError, setExpError] = useState<string | null>(null);
  const [deletingExpId, setDeletingExpId] = useState<string | null>(null);

  const rawMaterialProducts = useMemo(
    () => (productionEnabled ? products.filter((p) => isRawMaterial(p)) : []),
    [products, productionEnabled]
  );

  // Finished products eligible for direct purchasing (excludes pure racikan-dadakan items)
  const purchasableFinishedProducts = useMemo(
    () =>
      products.filter(
        (p) => !isRawMaterial(p) && !isOnSaleRecipeProduct(p)
      ),
    [products]
  );

  const scopedPool = useMemo(() => {
    if (!productionEnabled || purchaseScope === 'finished_product') {
      return purchasableFinishedProducts;
    }
    if (purchaseScope === 'raw_material') {
      return rawMaterialProducts;
    }
    return [...rawMaterialProducts, ...purchasableFinishedProducts];
  }, [
    productionEnabled,
    purchaseScope,
    purchasableFinishedProducts,
    rawMaterialProducts,
  ]);

  const handleChangeScope = (nextScope: PurchaseScope) => {
    setPurchaseScope(nextScope);
    if (rows.length > 0 && nextScope !== 'all') {
      const nextPool =
        nextScope === 'raw_material'
          ? rawMaterialProducts
          : purchasableFinishedProducts;
      const validIds = new Set(nextPool.map((p) => p.id));
      const filtered = rows.filter((r) => validIds.has(r.productId));
      setRows(filtered);
    }
  };

  const handleAddRow = () => {
    if (scopedPool.length === 0) return;
    const unused =
      scopedPool.find((p) => !rows.some((r) => r.productId === p.id)) ??
      scopedPool[0];
    const defaultQty = isRawMaterial(unused) ? 1000 : 10;
    const defaultTotal = Math.round(defaultQty * (unused.costPrice ?? 0));
    setRows((prev) => [
      ...prev,
      {
        productId: unused.id,
        quantity: defaultQty,
        lineTotal: defaultTotal,
      },
    ]);
  };

  const updateRow = (idx: number, patch: Partial<DraftPurchaseRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const removeRow = (idx: number) => {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const subtotal = useMemo(
    () =>
      rows.reduce((sum, r) => {
        return sum + Math.max(0, Math.round(r.lineTotal || 0));
      }, 0),
    [rows]
  );

  const numericAdditionalCost = Math.max(0, Math.round(Number(additionalCost) || 0));
  const grandTotalPurchase = subtotal + numericAdditionalCost;

  // Live HPP Weighted-Average preview for each row (supports smallest-unit cost like Rp 16/gram)
  const previewRows = useMemo(() => {
    const totalQtyAll = rows.reduce((s, r) => s + Math.max(0, r.quantity || 0), 0);
    return rows.map((row) => {
      const prod = products.find((p) => p.id === row.productId);
      const qty = Math.max(0, roundQty(row.quantity || 0));
      const itemSub = Math.max(0, Math.round(row.lineTotal || 0));
      const unitCost = qty > 0 ? roundUnitCost(itemSub / qty) : 0;

      const shareRatio =
        subtotal > 0 ? itemSub / subtotal : totalQtyAll > 0 ? qty / totalQtyAll : 0;
      const allocatedExtra = numericAdditionalCost * shareRatio;
      const effectiveTotalItemCost = itemSub + allocatedExtra;

      const prevStock = prod?.stock ?? 0;
      const prevCost = prod?.costPrice ?? 0;
      const totalNewStock = roundQty(prevStock + qty);
      const rawAvg =
        totalNewStock > 0
          ? (prevStock * prevCost + effectiveTotalItemCost) / totalNewStock
          : unitCost;
      const newAverageCost =
        prod && isRawMaterial(prod) ? roundUnitCost(rawAvg) : Math.round(rawAvg);

      return {
        row,
        prod,
        qty,
        unitCost,
        itemSub,
        prevStock,
        prevCost,
        newAverageCost,
      };
    });
  }, [rows, products, subtotal, numericAdditionalCost]);

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setPurchaseError(null);
    setPurchaseSuccess(null);

    if (!navigator.onLine) {
      setPurchaseError('Koneksi terputus. Periksa internet Anda.');
      return;
    }

    const cleanSupplier = supplierName.trim();
    if (cleanSupplier.length < 2 || cleanSupplier.length > 100) {
      setPurchaseError('Nama pemasok / supplier wajib diisi (2–100 karakter).');
      return;
    }
    if (rows.length === 0) {
      setPurchaseError('Tambahkan minimal 1 barang atau bahan baku yang dibeli.');
      return;
    }
    if (rows.length > 30) {
      setPurchaseError('Maksimal 30 item per faktur pembelian.');
      return;
    }

    for (const item of previewRows) {
      if (!item.prod) {
        setPurchaseError('Pilih item yang valid pada setiap baris.');
        return;
      }
      if (item.qty <= 0) {
        setPurchaseError(`Jumlah beli untuk "${item.prod.name}" harus lebih dari 0.`);
        return;
      }
      if (item.itemSub < 0) {
        setPurchaseError(`Total harga beli untuk "${item.prod.name}" tidak boleh negatif.`);
        return;
      }
    }

    setSavingPurchase(true);
    try {
      const rand = Math.floor(1000 + Math.random() * 9000);
      const purchaseNumber = `PO-${new Date().getFullYear()}-${rand}`;
      const purchaseId = `pur-${Date.now()}-${rand}`;

      const aggregatedByProduct = new Map<
        string,
        { qty: number; extraAndSub: number; prod: StoreProduct }
      >();

      const totalQtyAll = previewRows.reduce((s, p) => s + p.qty, 0);
      const lineItems: PurchaseLineItem[] = previewRows.map((item) => {
        const prod = item.prod!;
        const shareRatio =
          subtotal > 0 ? item.itemSub / subtotal : totalQtyAll > 0 ? item.qty / totalQtyAll : 0;
        const effectiveCost = item.itemSub + numericAdditionalCost * shareRatio;

        const existingAgg = aggregatedByProduct.get(prod.id);
        if (existingAgg) {
          existingAgg.qty = roundQty(existingAgg.qty + item.qty);
          existingAgg.extraAndSub += effectiveCost;
        } else {
          aggregatedByProduct.set(prod.id, {
            qty: item.qty,
            extraAndSub: effectiveCost,
            prod,
          });
        }

        return {
          productId: prod.id,
          productName: prod.name,
          unit: prod.unit,
          quantity: item.qty,
          unitCost: item.unitCost,
          subtotal: item.itemSub,
          previousStock: item.prevStock,
          previousCost: item.prevCost,
          newAverageCost: item.newAverageCost,
        };
      });

      const batch = writeBatch(db);
      const purchaseRef = doc(db, 'purchases', purchaseId);

      batch.set(purchaseRef, {
        userId,
        purchaseNumber,
        supplierName: cleanSupplier,
        purchaseDate,
        items: lineItems,
        subtotal,
        additionalCost: numericAdditionalCost,
        totalAmount: grandTotalPurchase,
        paymentMethod,
        paymentStatus: paymentMethod === 'tempo' ? 'belum_lunas' : 'lunas',
        ...(notes.trim() ? { notes: notes.trim().slice(0, 250) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Build updated product map so recipe finished goods can recalculate HPP automatically
      const updatedProductMap = new Map<string, StoreProduct>(
        products.map((p) => [p.id, { ...p }])
      );

      for (const [productId, agg] of aggregatedByProduct.entries()) {
        const oldStock = agg.prod.stock;
        const oldCost = agg.prod.costPrice ?? 0;
        const newStock = roundQty(oldStock + agg.qty);
        const rawAvg =
          newStock > 0 ? (oldStock * oldCost + agg.extraAndSub) / newStock : oldCost;
        const newAvgCost = isRawMaterial(agg.prod)
          ? roundUnitCost(rawAvg)
          : Math.round(rawAvg);

        batch.update(doc(db, 'products', productId), {
          stock: newStock,
          costPrice: newAvgCost,
          updatedAt: serverTimestamp(),
        });

        const cloned = updatedProductMap.get(productId);
        if (cloned) {
          cloned.stock = newStock;
          cloned.costPrice = newAvgCost;
        }
      }

      // Cascade HPP recalculation to finished products using any updated raw material
      for (const prod of products) {
        if (
          !isRawMaterial(prod) &&
          prod.useRecipe &&
          prod.recipeItems &&
          prod.recipeItems.length > 0 &&
          prod.recipeItems.some((ing) => aggregatedByProduct.has(ing.materialId)) &&
          !aggregatedByProduct.has(prod.id)
        ) {
          const nextBreakdown = computeRecipeBreakdown(
            prod.recipeItems,
            prod.recipeYield ?? 1,
            prod.recipeExtraCost ?? 0,
            prod.recipeCostMode ?? 'per_unit',
            updatedProductMap
          );
          batch.update(doc(db, 'products', prod.id), {
            costPrice: nextBreakdown.unitHpp,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();

      setSupplierName('');
      setAdditionalCost('0');
      setNotes('');
      setRows([]);
      setPurchaseSuccess(
        `Pembelian #${purchaseNumber} dicatat. Stok & HPP rata-rata (termasuk resep terkait) diperbarui otomatis.`
      );
      setTimeout(() => setPurchaseSuccess(null), 4000);
    } catch (err) {
      setPurchaseError(mapDatabaseErrorMessage(err));
    } finally {
      setSavingPurchase(false);
    }
  };

  const handleSettleTempo = async (purchase: StorePurchase) => {
    setSettlingId(purchase.id);
    try {
      await updateDoc(doc(db, 'purchases', purchase.id), {
        paymentStatus: 'lunas',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setPurchaseError(mapDatabaseErrorMessage(err));
    } finally {
      setSettlingId(null);
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError(null);
    const cleanTitle = expTitle.trim();
    const parsedAmount = Math.round(Number(expAmount) || 0);

    if (cleanTitle.length < 2 || cleanTitle.length > 100) {
      setExpError('Keterangan biaya wajib diisi (2–100 karakter).');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setExpError('Nominal biaya harus lebih dari Rp0.');
      return;
    }

    setSavingExp(true);
    try {
      const expId = `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'expenses', expId), {
        userId,
        title: cleanTitle,
        category: expCategory,
        amount: parsedAmount,
        expenseDate: expDate,
        paymentMethod: expMethod,
        createdAt: serverTimestamp(),
      });
      setExpTitle('');
      setExpAmount('');
    } catch (err) {
      setExpError(mapDatabaseErrorMessage(err));
    } finally {
      setSavingExp(false);
    }
  };

  const handleDeleteExpense = async (expId: string) => {
    setDeletingExpId(expId);
    try {
      await deleteDoc(doc(db, 'expenses', expId));
    } catch (err) {
      setExpError(mapDatabaseErrorMessage(err));
    } finally {
      setDeletingExpId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Segmented Sub-Tab */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
        <button
          type="button"
          onClick={() => setSubTab('pembelian')}
          className={`min-h-[40px] px-4 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-2 ${
            subTab === 'pembelian'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <PackagePlus className="w-4 h-4" />
          <span>Pembelian Barang (Kulakan)</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('beban')}
          className={`min-h-[40px] px-4 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-2 ${
            subTab === 'beban'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>Biaya Operasional ({expenses.length})</span>
        </button>
      </div>

      {/* SUB-TAB 1: PEMBELIAN BARANG & AUTO-HPP */}
      {subTab === 'pembelian' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Purchase Entry Form */}
          <form
            onSubmit={handleSavePurchase}
            className="lg:col-span-7 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-5"
          >
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-900">
                Catat Pembelian Stok / Kulakan
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {productionEnabled
                  ? 'Stok barang dagangan atau bahan baku beserta HPP rata-rata per satuan terkecil dihitung otomatis saat disimpan.'
                  : 'Stok barang dagangan dan HPP rata-rata tertimbang dihitung otomatis oleh sistem saat disimpan.'}
              </p>
            </div>

            {purchaseError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{purchaseError}</span>
              </div>
            )}

            {purchaseSuccess && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{purchaseSuccess}</span>
              </div>
            )}

            {/* Smart Kulakan Type Selector (only shown when Bahan Baku / Production mode is enabled) */}
            {productionEnabled && (
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Apa yang sedang Anda kulakan?
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleChangeScope('raw_material')}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                      purchaseScope === 'raw_material'
                        ? 'bg-teal-50/70 border-[#0F766E] ring-1 ring-[#0F766E]'
                        : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Layers
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        purchaseScope === 'raw_material'
                          ? 'text-[#0F766E]'
                          : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Bahan Baku
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Update stok &amp; modal per gram/ml/pcs
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleChangeScope('finished_product')}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                      purchaseScope === 'finished_product'
                        ? 'bg-teal-50/70 border-[#0F766E] ring-1 ring-[#0F766E]'
                        : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Box
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        purchaseScope === 'finished_product'
                          ? 'text-[#0F766E]'
                          : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Barang Jadi
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Tambah stok produk dagangan siap jual
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleChangeScope('all')}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                      purchaseScope === 'all'
                        ? 'bg-teal-50/70 border-[#0F766E] ring-1 ring-[#0F766E]'
                        : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <PackagePlus
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        purchaseScope === 'all'
                          ? 'text-[#0F766E]'
                          : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Campuran
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Gabung bahan baku &amp; barang jadi
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Pemasok / Supplier
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Contoh: Grosir Sumber Rezeki"
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tanggal Beli
                </label>
                <input
                  type="date"
                  required
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-700">
                  {purchaseScope === 'raw_material' && productionEnabled
                    ? 'Daftar Bahan Baku Dibeli'
                    : purchaseScope === 'finished_product'
                    ? 'Daftar Barang Jadi Dibeli'
                    : 'Daftar Item Dibeli'}
                </p>
                <button
                  type="button"
                  disabled={scopedPool.length === 0}
                  onClick={handleAddRow}
                  className="min-h-[38px] px-3 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {purchaseScope === 'raw_material' && productionEnabled
                      ? 'Tambah Bahan Baku'
                      : 'Tambah Baris Barang'}
                  </span>
                </button>
              </div>

              {scopedPool.length === 0 ? (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                  {purchaseScope === 'raw_material' && productionEnabled
                    ? 'Belum ada data Bahan Baku. Tambahkan item bertipe "Bahan Baku" terlebih dahulu di tab Produk.'
                    : 'Belum ada Barang Jadi terdaftar di tab Produk untuk dikulak.'}
                </p>
              ) : rows.length === 0 ? (
                <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center">
                  <p className="text-xs text-slate-500 mb-3">
                    {purchaseScope === 'raw_material' && productionEnabled
                      ? 'Pilih bahan baku yang dibeli, lalu masukkan berat/isi dan total harganya.'
                      : 'Belum ada barang pada faktur pembelian ini.'}
                  </p>
                  <button
                    type="button"
                    onClick={handleAddRow}
                    className="min-h-[40px] px-4 text-xs font-semibold bg-teal-800 text-white rounded-xl hover:bg-teal-900"
                  >
                    {purchaseScope === 'raw_material' && productionEnabled
                      ? '+ Pilih Bahan Baku Pertama'
                      : '+ Pilih Barang Pertama'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {previewRows.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <select
                          aria-label="Pilih item dibeli"
                          value={item.row.productId}
                          onChange={(e) => {
                            const nextProd = products.find((p) => p.id === e.target.value);
                            const nextQty = nextProd && isRawMaterial(nextProd) ? 1000 : 10;
                            updateRow(idx, {
                              productId: e.target.value,
                              quantity: nextQty,
                              lineTotal: Math.round(nextQty * (nextProd?.costPrice ?? 0)),
                            });
                          }}
                          className="flex-1 min-h-[42px] px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                        >
                          {purchaseScope === 'all' && productionEnabled ? (
                            <>
                              {rawMaterialProducts.length > 0 && (
                                <optgroup label="Bahan Baku (Produksi)">
                                  {rawMaterialProducts.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      [Bahan Baku] {p.name} (Stok: {p.stock} {p.unit})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {purchasableFinishedProducts.length > 0 && (
                                <optgroup label="Barang Jadi">
                                  {purchasableFinishedProducts.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      [Barang Jadi] {p.name} (Stok: {p.stock} {p.unit})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </>
                          ) : (
                            scopedPool.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} (Stok: {p.stock} {p.unit})
                              </option>
                            ))
                          )}
                        </select>

                        <button
                          type="button"
                          onClick={() => removeRow(idx)}
                          aria-label="Hapus baris"
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-700 hover:bg-red-50 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">
                            Jumlah ({item.prod?.unit || 'pcs'})
                          </label>
                          <input
                            type="number"
                            min={0.01}
                            step="any"
                            required
                            value={item.row.quantity}
                            onChange={(e) =>
                              updateRow(idx, { quantity: Number(e.target.value) })
                            }
                            className="w-full min-h-[40px] px-3 text-sm tabular-nums bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-1">
                            Total Harga Beli (Rp)
                          </label>
                          <input
                            type="number"
                            min={0}
                            required
                            value={item.row.lineTotal}
                            onChange={(e) =>
                              updateRow(idx, { lineTotal: Number(e.target.value) })
                            }
                            placeholder="16000"
                            className="w-full min-h-[40px] px-3 text-sm tabular-nums bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1 flex flex-col justify-end">
                          <span className="text-[11px] text-slate-500">
                            Modal / {item.prod?.unit || 'pcs'}
                          </span>
                          <span className="text-sm font-semibold text-slate-900 tabular-nums py-2">
                            {formatUnitCostRupiah(item.unitCost)}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                        <span>
                          Modal Lama: {formatUnitCostRupiah(item.prevCost)}/{item.prod?.unit}
                        </span>
                        <span className="font-semibold text-[#0F766E] tabular-nums">
                          Modal Rata-rata Baru: {formatUnitCostRupiah(item.newAverageCost)}/{item.prod?.unit}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Biaya Angkut / Ongkir Kulakan (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={additionalCost}
                  onChange={(e) => setAdditionalCost(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Otomatis dialokasikan proporsional ke HPP barang.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Metode Pembayaran Supplier
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(e.target.value as PurchasePaymentMethod)
                  }
                  className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
                >
                  <option value="tunai">Tunai (Kas Toko)</option>
                  <option value="transfer">Transfer Bank</option>
                  <option value="tempo">Tempo / Utang Usaha</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Catatan Faktur (Opsional)
              </label>
              <input
                type="text"
                maxLength={250}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: No. Nota 104, jatuh tempo 14 hari"
                className="w-full min-h-[44px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">Total Pembelian</p>
                <p className="text-xl font-bold text-slate-900 tabular-nums">
                  {formatRupiah(grandTotalPurchase)}
                </p>
              </div>
              <button
                type="submit"
                disabled={savingPurchase || rows.length === 0}
                className="min-h-[48px] px-6 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors"
              >
                {savingPurchase ? 'Menyimpan...' : 'Simpan Pembelian & Update HPP'}
              </button>
            </div>
          </form>

          {/* Purchase History Ledger */}
          <div className="lg:col-span-5 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Riwayat Pembelian ({purchases.length})
              </h2>
            </div>

            {purchases.length === 0 ? (
              <div className="py-10 text-center">
                <Receipt className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm text-slate-500">
                  Belum ada catatan pembelian barang.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto pr-1">
                {purchases.map((pur) => (
                  <div key={pur.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs font-semibold text-slate-900">
                          #{pur.purchaseNumber} · {pur.purchaseDate}
                        </p>
                        <p className="text-sm font-semibold text-slate-800">
                          {pur.supplierName}
                        </p>
                      </div>
                      <span className="text-sm font-bold text-slate-900 tabular-nums shrink-0">
                        {formatRupiah(pur.totalAmount)}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600">
                      {pur.items
                        .map((i) => `${i.quantity} ${i.unit} ${i.productName}`)
                        .join(', ')}
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span
                        className={`text-xs font-medium ${
                          pur.paymentStatus === 'lunas'
                            ? 'text-teal-800'
                            : 'text-amber-700'
                        }`}
                      >
                        {pur.paymentMethod.toUpperCase()} ·{' '}
                        {pur.paymentStatus === 'lunas' ? 'Lunas' : 'Tempo (Belum Lunas)'}
                      </span>

                      {pur.paymentStatus === 'belum_lunas' && (
                        <button
                          type="button"
                          disabled={settlingId === pur.id}
                          onClick={() => handleSettleTempo(pur)}
                          className="min-h-[34px] px-3 text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200 rounded-lg hover:bg-amber-100"
                        >
                          {settlingId === pur.id ? 'Memproses...' : 'Tandai Lunas'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: BIAYA OPERASIONAL */}
      {subTab === 'beban' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveExpense}
            className="lg:col-span-5 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4"
          >
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-900">
                Catat Biaya Operasional
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Pengeluaran operasional dihitung otomatis sebagai pengurang Laba Bersih &amp; Arus Kas.
              </p>
            </div>

            {expError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{expError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Keterangan Biaya
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                placeholder="Contoh: Token Listrik Toko Bulan Ini"
                className="w-full min-h-[44px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kategori Beban
                </label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="w-full min-h-[44px] px-3 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nominal (Rp)
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="150000"
                  className="w-full min-h-[44px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Tanggal
                </label>
                <input
                  type="date"
                  required
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Sumber Kas
                </label>
                <select
                  value={expMethod}
                  onChange={(e) => setExpMethod(e.target.value as PosPaymentMethod)}
                  className="w-full min-h-[44px] px-3 text-sm bg-white border border-slate-200 rounded-xl"
                >
                  <option value="tunai">Tunai</option>
                  <option value="transfer">Transfer</option>
                  <option value="qris">QRIS</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingExp}
              className="w-full min-h-[46px] px-5 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 transition-colors"
            >
              {savingExp ? 'Menyimpan...' : 'Catat Biaya Operasional'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Daftar Pengeluaran Operasional ({expenses.length})
            </h2>

            {expenses.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                Belum ada pengeluaran operasional tercatat.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">
                        {expenseCategoryLabel(exp.category)} · {exp.expenseDate} ·{' '}
                        {exp.paymentMethod.toUpperCase()}
                      </p>
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {exp.title}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatRupiah(exp.amount)}
                      </span>
                      <button
                        type="button"
                        disabled={deletingExpId === exp.id}
                        onClick={() => handleDeleteExpense(exp.id)}
                        aria-label={`Hapus ${exp.title}`}
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
