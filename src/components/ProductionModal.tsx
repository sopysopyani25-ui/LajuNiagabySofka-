import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChefHat,
  Factory,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  db,
  formatRupiah,
  mapDatabaseErrorMessage,
} from '../firebase';
import type { ProductionMaterialUsage, StoreProduct } from '../types';
import {
  computeRecipeBreakdown,
  formatUnitCostRupiah,
  isRawMaterial,
  roundQty,
} from '../utils/recipeMath';

interface ProductionModalProps {
  isOpen: boolean;
  userId: string;
  initialProduct: StoreProduct | null;
  allProducts: StoreProduct[];
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ProductionModal({
  isOpen,
  userId,
  initialProduct,
  allProducts,
  onClose,
  onSuccess,
}: ProductionModalProps) {
  const recipeProducts = useMemo(
    () =>
      allProducts.filter(
        (p) =>
          !isRawMaterial(p) &&
          p.useRecipe &&
          p.recipeItems &&
          p.recipeItems.length > 0
      ),
    [allProducts]
  );

  const productMap = useMemo(
    () => new Map(allProducts.map((p) => [p.id, p])),
    [allProducts]
  );

  const [selectedProductId, setSelectedProductId] = useState('');
  const [quantityProduced, setQuantityProduced] = useState('10');
  const [productionDate, setProductionDate] = useState(todayStr);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setNotes('');
    setProductionDate(todayStr());

    if (initialProduct && recipeProducts.some((p) => p.id === initialProduct.id)) {
      setSelectedProductId(initialProduct.id);
      setQuantityProduced(String(Math.max(1, initialProduct.recipeYield ?? 10)));
    } else if (recipeProducts.length > 0) {
      setSelectedProductId(recipeProducts[0].id);
      setQuantityProduced(String(Math.max(1, recipeProducts[0].recipeYield ?? 10)));
    } else {
      setSelectedProductId('');
      setQuantityProduced('10');
    }
  }, [isOpen, initialProduct, recipeProducts]);

  const selectedProduct = useMemo(
    () => recipeProducts.find((p) => p.id === selectedProductId) ?? null,
    [recipeProducts, selectedProductId]
  );

  const qtyNum = Math.max(0, Math.round(Number(quantityProduced) || 0));

  const calculation = useMemo(() => {
    if (!selectedProduct) return null;
    const yieldVal = Math.max(1, selectedProduct.recipeYield ?? 1);
    const ratio = qtyNum / yieldVal;
    const breakdown = computeRecipeBreakdown(
      selectedProduct.recipeItems ?? [],
      yieldVal,
      selectedProduct.recipeExtraCost ?? 0,
      selectedProduct.recipeCostMode ?? 'per_unit',
      productMap
    );

    const materials = (selectedProduct.recipeItems ?? []).map((ing) => {
      const mat = productMap.get(ing.materialId);
      const currentStock = mat?.stock ?? 0;
      const unitCost = mat?.costPrice ?? 0;
      const neededQty = roundQty(ing.quantity * ratio);
      const remainingStock = roundQty(currentStock - neededQty);
      const isEnough = Boolean(mat) && currentStock >= neededQty;

      return {
        materialId: ing.materialId,
        materialName: mat?.name ?? ing.materialName,
        unit: mat?.unit ?? ing.unit,
        neededQty,
        currentStock,
        remainingStock,
        unitCost,
        totalCost: Math.round(neededQty * unitCost),
        isEnough,
      };
    });

    const materialCostTotal = materials.reduce((s, m) => s + m.totalCost, 0);
    const extraCostTotal = Math.round(breakdown.extraCostPerUnit * qtyNum);
    const totalProductionCost = materialCostTotal + extraCostTotal;
    const unitHpp = qtyNum > 0 ? Math.round(totalProductionCost / qtyNum) : breakdown.unitHpp;
    const allMaterialsEnough = materials.every((m) => m.isEnough);

    return {
      materials,
      materialCostTotal,
      extraCostTotal,
      totalProductionCost,
      unitHpp,
      allMaterialsEnough,
    };
  }, [selectedProduct, qtyNum, productMap]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!navigator.onLine) {
      setErrorMsg('Koneksi terputus. Periksa internet Anda.');
      return;
    }
    if (!selectedProduct || !calculation) {
      setErrorMsg('Pilih produk dengan resep bahan baku yang valid.');
      return;
    }
    if (qtyNum <= 0 || qtyNum > 1000000) {
      setErrorMsg('Jumlah hasil produksi harus lebih dari 0.');
      return;
    }
    if (!calculation.allMaterialsEnough) {
      const short = calculation.materials.find((m) => !m.isEnough);
      setErrorMsg(
        `Stok bahan baku "${short?.materialName}" tidak mencukupi (butuh ${short?.neededQty} ${short?.unit}, tersedia ${short?.currentStock} ${short?.unit}).`
      );
      return;
    }

    setSaving(true);
    try {
      const rand = Math.floor(1000 + Math.random() * 9000);
      const productionNumber = `PRD-${new Date().getFullYear()}-${rand}`;
      const productionId = `prdlog-${Date.now()}-${rand}`;

      const materialsUsed: ProductionMaterialUsage[] = calculation.materials.map((m) => ({
        materialId: m.materialId,
        materialName: m.materialName,
        unit: m.unit,
        quantityUsed: m.neededQty,
        unitCost: m.unitCost,
        totalCost: m.totalCost,
      }));

      const batch = writeBatch(db);
      batch.set(doc(db, 'productions', productionId), {
        userId,
        productionNumber,
        productId: selectedProduct.id,
        productName: selectedProduct.name,
        unit: selectedProduct.unit,
        quantityProduced: qtyNum,
        materialsUsed,
        materialCostTotal: calculation.materialCostTotal,
        extraCostTotal: calculation.extraCostTotal,
        totalProductionCost: calculation.totalProductionCost,
        unitHpp: calculation.unitHpp,
        productionDate,
        ...(notes.trim() ? { notes: notes.trim().slice(0, 250) } : {}),
        createdAt: serverTimestamp(),
      });

      // Aggregate deduction per materialId in case same material appears twice
      const matDeductMap = new Map<string, number>();
      for (const m of calculation.materials) {
        matDeductMap.set(
          m.materialId,
          roundQty((matDeductMap.get(m.materialId) ?? 0) + m.neededQty)
        );
      }

      for (const [matId, deductQty] of matDeductMap.entries()) {
        const liveMat = productMap.get(matId);
        if (liveMat) {
          batch.update(doc(db, 'products', matId), {
            stock: Math.max(0, roundQty(liveMat.stock - deductQty)),
            updatedAt: serverTimestamp(),
          });
        }
      }

      // Increment finished product stock & update moving-average costPrice
      const prevStock = Math.max(0, selectedProduct.stock);
      const prevCost = selectedProduct.costPrice ?? calculation.unitHpp;
      const nextStock = roundQty(prevStock + qtyNum);
      const blendedHpp =
        nextStock > 0
          ? Math.round(
              (prevStock * prevCost + qtyNum * calculation.unitHpp) / nextStock
            )
          : calculation.unitHpp;

      batch.update(doc(db, 'products', selectedProduct.id), {
        stock: nextStock,
        costPrice: blendedHpp,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      onSuccess?.(
        `Produksi #${productionNumber} selesai: +${qtyNum} ${selectedProduct.unit} ${selectedProduct.name} & stok bahan baku terpotong otomatis.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(mapDatabaseErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="production-modal-title"
    >
      <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col shadow-xl">
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />

        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center">
              <Factory className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="production-modal-title"
                className="font-display text-lg font-semibold text-slate-900"
              >
                Catat Produksi Batch
              </h2>
              <p className="text-xs text-slate-500">
                Tambah stok produk jadi &amp; potong stok bahan baku sesuai resep
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal produksi"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {recipeProducts.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center mx-auto">
              <ChefHat className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-900">
              Belum ada produk dengan resep
            </p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Buat atau ubah Produk Siap Jual lalu aktifkan opsi &quot;Buat dari Bahan Baku (Resep)&quot; untuk mencatat produksi batch.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-5 bg-[#0F766E] text-white text-xs font-semibold rounded-xl"
            >
              Mengerti
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="prod-batch-select"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Pilih Produk Jadi
              </label>
              <select
                id="prod-batch-select"
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              >
                {recipeProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Stok saat ini: {p.stock} {p.unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="prod-batch-qty"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Jumlah Hasil Jadi ({selectedProduct?.unit ?? 'pcs'})
                </label>
                <input
                  id="prod-batch-qty"
                  type="number"
                  required
                  min={1}
                  max={1000000}
                  value={quantityProduced}
                  onChange={(e) => setQuantityProduced(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 text-sm font-semibold tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              <div>
                <label
                  htmlFor="prod-batch-date"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Tanggal Produksi
                </label>
                <input
                  id="prod-batch-date"
                  type="date"
                  required
                  value={productionDate}
                  onChange={(e) => setProductionDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>
            </div>

            {/* Materials Requirement Preview */}
            {calculation && (
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-slate-700">
                  Pemotongan Stok Bahan Baku Otomatis
                </p>
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-slate-50/70">
                  {calculation.materials.map((m, idx) => (
                    <div
                      key={idx}
                      className="p-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {m.materialName}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          Stok: {m.currentStock} {m.unit} → Sisa:{' '}
                          <span
                            className={
                              m.isEnough ? 'text-[#0F766E] font-medium' : 'text-red-700 font-semibold'
                            }
                          >
                            {m.remainingStock} {m.unit}
                          </span>{' '}
                          ({formatUnitCostRupiah(m.unitCost)}/{m.unit})
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`font-semibold tabular-nums ${
                            m.isEnough ? 'text-slate-900' : 'text-red-700'
                          }`}
                        >
                          -{m.neededQty} {m.unit}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {formatRupiah(m.totalCost)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-3.5 rounded-xl bg-teal-50/80 border border-teal-200 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-700">
                    <span>Total Biaya Bahan Baku</span>
                    <span className="tabular-nums font-medium">
                      {formatRupiah(calculation.materialCostTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-700">
                    <span>Biaya Operasional / Tenaga / Kemasan</span>
                    <span className="tabular-nums font-medium">
                      {formatRupiah(calculation.extraCostTotal)}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-teal-200 flex justify-between font-bold text-[#0F766E] text-sm">
                    <span>HPP Otomatis per {selectedProduct?.unit}</span>
                    <span className="tabular-nums">
                      {formatRupiah(calculation.unitHpp)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="prod-batch-notes"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Catatan Produksi (Opsional)
              </label>
              <input
                id="prod-batch-notes"
                type="text"
                maxLength={250}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Batch pagi oven 1"
                className="w-full min-h-[42px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>

            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 text-sm font-medium border border-slate-200 rounded-xl hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving || !calculation?.allMaterialsEnough || qtyNum <= 0}
                className="min-h-[44px] px-5 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors"
              >
                {saving
                  ? 'Memproses...'
                  : `Simpan Produksi (+${qtyNum} ${selectedProduct?.unit ?? ''})`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
