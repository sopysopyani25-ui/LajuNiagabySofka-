import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Box,
  ChefHat,
  Factory,
  Flame,
  Layers,
  Package,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatRupiah } from '../firebase';
import type {
  BusinessMode,
  ProductItemType,
  RecipeCostMode,
  RecipeIngredient,
  StockDeductionMode,
  StoreProduct,
} from '../types';
import {
  computeRecipeBreakdown,
  formatUnitCostRupiah,
  isProductionFeatureEnabled,
  isRawMaterial,
  roundUnitCost,
} from '../utils/recipeMath';

export interface ProductSavePayload {
  name: string;
  sku: string;
  category: string;
  price: number;
  costPrice: number;
  stock: number;
  unit: string;
  itemType: ProductItemType;
  useRecipe: boolean;
  recipeYield: number;
  recipeCostMode: RecipeCostMode;
  recipeExtraCost: number;
  recipeItems: RecipeIngredient[];
  stockDeductionMode: StockDeductionMode;
}

type FinishedProductType = 'simple_finished' | 'on_sale_recipe' | 'batch_recipe';

interface ProductModalProps {
  isOpen: boolean;
  product: StoreProduct | null;
  allProducts: StoreProduct[];
  businessMode?: BusinessMode;
  defaultItemType?: ProductItemType;
  onClose: () => void;
  onSave: (payload: ProductSavePayload) => Promise<void>;
  onDelete?: (productId: string) => Promise<void>;
}

const FINISHED_CATEGORIES = [
  'Makanan & Minuman',
  'Kue & Roti',
  'Kopi & Minuman Kekinian',
  'Sembako',
  'Kebutuhan Harian',
  'Fashion',
  'Lainnya',
];

const RAW_MATERIAL_CATEGORIES = [
  'Bahan Makanan & Minuman',
  'Gula, Kopi & Susu',
  'Tepung & Bahan Kue',
  'Kemasan & Gelas',
  'Bumbu & Pelengkap',
  'Lainnya',
];

const FINISHED_UNITS = ['pcs', 'porsi', 'cup', 'botol', 'box', 'pack', 'bungkus', 'kg'];
const RAW_UNITS = ['gram', 'ml', 'pcs', 'butir', 'lembar', 'sachet', 'kg', 'liter'];

export function ProductModal({
  isOpen,
  product,
  allProducts,
  businessMode = 'hybrid',
  defaultItemType = 'finished_product',
  onClose,
  onSave,
  onDelete,
}: ProductModalProps) {
  const productionEnabled = isProductionFeatureEnabled(businessMode);

  const [itemType, setItemType] = useState<ProductItemType>('finished_product');
  const [finishedType, setFinishedType] =
    useState<FinishedProductType>('simple_finished');

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState(FINISHED_CATEGORIES[0]);
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [stock, setStock] = useState('');
  const [unit, setUnit] = useState('pcs');

  // Recipe parameters
  const [recipeYield, setRecipeYield] = useState('1');
  const [recipeCostMode, setRecipeCostMode] = useState<RecipeCostMode>('per_unit');
  const [recipeExtraCost, setRecipeExtraCost] = useState('0');
  const [recipeItems, setRecipeItems] = useState<RecipeIngredient[]>([]);

  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rawMaterials = useMemo(
    () => allProducts.filter((p) => isRawMaterial(p) && p.id !== product?.id),
    [allProducts, product?.id]
  );

  const productMap = useMemo(
    () => new Map(allProducts.map((p) => [p.id, p])),
    [allProducts]
  );

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setConfirmingDelete(false);

    if (product) {
      const type: ProductItemType = product.itemType ?? 'finished_product';
      setItemType(type);
      const inferredFinishedType: FinishedProductType = !product.useRecipe
        ? 'simple_finished'
        : product.stockDeductionMode === 'on_sale'
        ? 'on_sale_recipe'
        : 'batch_recipe';
      setFinishedType(inferredFinishedType);

      setName(product.name);
      setSku(product.sku || '');
      setCategory(
        product.category ||
          (type === 'raw_material' ? RAW_MATERIAL_CATEGORIES[0] : FINISHED_CATEGORIES[0])
      );
      setPrice(String(product.price));
      setCostPrice(String(product.costPrice ?? 0));
      setStock(String(product.stock));
      setUnit(product.unit || (type === 'raw_material' ? 'gram' : 'pcs'));
      setRecipeYield(String(product.recipeYield ?? 1));
      setRecipeCostMode(product.recipeCostMode ?? 'per_unit');
      setRecipeExtraCost(String(product.recipeExtraCost ?? 0));
      setRecipeItems(product.recipeItems ? [...product.recipeItems] : []);
    } else {
      const initialType: ProductItemType = productionEnabled
        ? defaultItemType
        : 'finished_product';
      const initialFinishedType: FinishedProductType =
        businessMode === 'culinary_production' ? 'on_sale_recipe' : 'simple_finished';

      setItemType(initialType);
      setFinishedType(initialFinishedType);
      setName('');
      setSku('');
      setCategory(
        initialType === 'raw_material'
          ? RAW_MATERIAL_CATEGORIES[0]
          : FINISHED_CATEGORIES[0]
      );
      setPrice('');
      setCostPrice('');
      setStock(
        initialType === 'raw_material' || initialFinishedType === 'on_sale_recipe'
          ? '0'
          : '10'
      );
      setUnit(
        initialType === 'raw_material'
          ? 'gram'
          : initialFinishedType === 'on_sale_recipe'
          ? 'cup'
          : 'pcs'
      );
      setRecipeYield('1');
      setRecipeCostMode('per_unit');
      setRecipeExtraCost('0');
      setRecipeItems([]);
    }
  }, [isOpen, product, defaultItemType, businessMode, productionEnabled]);

  const useRecipe =
    itemType === 'finished_product' && finishedType !== 'simple_finished';
  const stockDeductionMode: StockDeductionMode =
    finishedType === 'on_sale_recipe' ? 'on_sale' : 'batch_production';

  const recipeBreakdown = useMemo(
    () =>
      computeRecipeBreakdown(
        recipeItems,
        Number(recipeYield) || 1,
        Number(recipeExtraCost) || 0,
        recipeCostMode,
        productMap
      ),
    [recipeItems, recipeYield, recipeExtraCost, recipeCostMode, productMap]
  );

  if (!isOpen) return null;

  const handleSwitchItemType = (nextType: ProductItemType) => {
    setItemType(nextType);
    if (!product) {
      if (nextType === 'raw_material') {
        setCategory(RAW_MATERIAL_CATEGORIES[0]);
        setUnit('gram');
        setStock('0');
      } else {
        setCategory(FINISHED_CATEGORIES[0]);
        setUnit(finishedType === 'on_sale_recipe' ? 'cup' : 'pcs');
        setStock(finishedType === 'on_sale_recipe' ? '0' : '10');
      }
    }
  };

  const handleSelectFinishedType = (nextFinishedType: FinishedProductType) => {
    setFinishedType(nextFinishedType);
    if (!product) {
      if (nextFinishedType === 'simple_finished') {
        setStock('10');
        setUnit('pcs');
      } else if (nextFinishedType === 'on_sale_recipe') {
        setStock('0');
        setRecipeYield('1');
        setRecipeCostMode('per_unit');
        if (unit === 'pcs') setUnit('cup');
      } else {
        setStock('0');
        setRecipeYield('10');
        setRecipeCostMode('per_batch');
      }
    } else if (nextFinishedType === 'batch_recipe' && Number(recipeYield) <= 1) {
      setRecipeYield('10');
      setRecipeCostMode('per_batch');
    }
  };

  const handleAddRecipeIngredient = () => {
    if (rawMaterials.length === 0) return;
    const nextMat =
      rawMaterials.find((m) => !recipeItems.some((r) => r.materialId === m.id)) ??
      rawMaterials[0];
    setRecipeItems((prev) => [
      ...prev,
      {
        materialId: nextMat.id,
        materialName: nextMat.name,
        unit: nextMat.unit,
        quantity: 10,
      },
    ]);
  };

  const handleUpdateIngredient = (idx: number, patch: Partial<RecipeIngredient>) => {
    setRecipeItems((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleRemoveIngredient = (idx: number) => {
    setRecipeItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const effectiveCost =
    itemType === 'finished_product' && useRecipe
      ? recipeBreakdown.unitHpp
      : roundUnitCost(Number(costPrice) || 0);

  const numericPrice = Number(price) || 0;
  const unitMargin = numericPrice - effectiveCost;
  const marginPct = numericPrice > 0 ? Math.round((unitMargin / numericPrice) * 100) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = name.trim();
    const cleanSku = sku.trim();
    const cleanCategory = category.trim();
    const cleanUnit = unit.trim();
    const parsedPrice = itemType === 'raw_material' ? 0 : Number(price);
    const parsedCost =
      itemType === 'finished_product' && useRecipe
        ? recipeBreakdown.unitHpp
        : costPrice.trim() === ''
        ? 0
        : Number(costPrice);
    const parsedStock =
      itemType === 'finished_product' && useRecipe && stockDeductionMode === 'on_sale'
        ? Math.max(0, Number(stock) || 0)
        : Number(stock);

    if (cleanName.length < 1 || cleanName.length > 100) {
      setErrorMsg('Nama item wajib diisi (maksimal 100 karakter).');
      return;
    }
    if (
      itemType === 'finished_product' &&
      (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 1000000000)
    ) {
      setErrorMsg('Harga jual harus berupa angka valid (0 – 1.000.000.000).');
      return;
    }
    if (!Number.isFinite(parsedCost) || parsedCost < 0 || parsedCost > 1000000000) {
      setErrorMsg('Harga modal / HPP harus berupa angka valid minimal 0.');
      return;
    }
    if (!Number.isFinite(parsedStock) || parsedStock < 0 || parsedStock > 10000000) {
      setErrorMsg('Stok harus berupa angka valid minimal 0.');
      return;
    }
    if (cleanUnit.length < 1 || cleanUnit.length > 20) {
      setErrorMsg('Satuan wajib diisi.');
      return;
    }

    const parsedYield = Math.max(1, Math.round(Number(recipeYield) || 1));
    const parsedExtra = Math.max(0, Math.round(Number(recipeExtraCost) || 0));

    if (itemType === 'finished_product' && useRecipe) {
      if (recipeItems.length === 0) {
        setErrorMsg('Tambahkan minimal 1 bahan baku pada resep produk ini.');
        return;
      }
      if (recipeItems.length > 30) {
        setErrorMsg('Maksimal 30 bahan baku per resep.');
        return;
      }
      for (const ing of recipeItems) {
        if (!ing.materialId || !Number.isFinite(ing.quantity) || ing.quantity <= 0) {
          setErrorMsg(
            `Takaran pemakaian untuk "${ing.materialName || 'bahan baku'}" harus lebih dari 0.`
          );
          return;
        }
      }
    }

    setSaving(true);
    try {
      await onSave({
        name: cleanName,
        sku: cleanSku.slice(0, 40),
        category: cleanCategory.slice(0, 50),
        price: Math.round(parsedPrice),
        costPrice:
          itemType === 'raw_material'
            ? roundUnitCost(parsedCost)
            : Math.round(parsedCost),
        stock: Math.round(parsedStock * 1000) / 1000,
        unit: cleanUnit,
        itemType,
        useRecipe: itemType === 'finished_product' ? useRecipe : false,
        recipeYield: parsedYield,
        recipeCostMode,
        recipeExtraCost: parsedExtra,
        recipeItems:
          itemType === 'finished_product' && useRecipe
            ? recipeItems.map((r) => {
                const liveMat = productMap.get(r.materialId);
                return {
                  materialId: r.materialId,
                  materialName: liveMat?.name ?? r.materialName,
                  unit: liveMat?.unit ?? r.unit,
                  quantity: Math.round(r.quantity * 1000) / 1000,
                };
              })
            : [],
        stockDeductionMode:
          itemType === 'finished_product' && useRecipe
            ? stockDeductionMode
            : 'batch_production',
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan item.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!product || !onDelete) return;
    setErrorMsg(null);
    setDeleting(true);
    try {
      await onDelete(product.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus item.');
    } finally {
      setDeleting(false);
    }
  };

  const categories =
    itemType === 'raw_material' ? RAW_MATERIAL_CATEGORIES : FINISHED_CATEGORIES;
  const unitOptions = itemType === 'raw_material' ? RAW_UNITS : FINISHED_UNITS;

  const showTypeSwitcher = productionEnabled || itemType === 'raw_material';
  const showThreeTypeCards =
    itemType === 'finished_product' && (productionEnabled || useRecipe);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col shadow-xl">
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />

        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <h2
            id="product-modal-title"
            className="font-display text-lg sm:text-xl font-semibold text-slate-900"
          >
            {product
              ? itemType === 'raw_material'
                ? 'Ubah Bahan Baku'
                : 'Ubah Produk'
              : itemType === 'raw_material'
              ? 'Tambah Bahan Baku Baru'
              : 'Tambah Produk Baru'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal produk"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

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

          {/* Master Switcher: Produk Siap Jual vs Bahan Baku (hidden in pure Retail mode) */}
          {showTypeSwitcher && (
            <div>
              <p className="text-xs font-semibold text-slate-700 mb-1.5">
                Kelompok Item
              </p>
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => handleSwitchItemType('finished_product')}
                  className={`min-h-[42px] px-3 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors ${
                    itemType === 'finished_product'
                      ? 'bg-white text-[#0F766E] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Package className="w-4 h-4" />
                  <span>Produk Siap Jual</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchItemType('raw_material')}
                  className={`min-h-[42px] px-3 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors ${
                    itemType === 'raw_material'
                      ? 'bg-white text-[#0F766E] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-4 h-4" />
                  <span>Bahan Baku</span>
                </button>
              </div>
            </div>
          )}

          {/* 3 Clear Product Type Cards (Tipe A, Tipe B, Tipe C) */}
          {showThreeTypeCards && (
            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">
                Pilih Tipe Produk
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectFinishedType('simple_finished')}
                  aria-pressed={finishedType === 'simple_finished'}
                  className={`p-3 rounded-xl border text-left transition-colors flex flex-col justify-between gap-2 ${
                    finishedType === 'simple_finished'
                      ? 'bg-teal-50/70 border-[#0F766E] ring-1 ring-[#0F766E]'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#0F766E]">
                      Tipe A
                    </span>
                    <Box
                      className={`w-4 h-4 ${
                        finishedType === 'simple_finished'
                          ? 'text-[#0F766E]'
                          : 'text-slate-400'
                      }`}
                    />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Barang Jadi
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      Beli &amp; jual langsung. Input manual modal HPP dan stok awal.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectFinishedType('on_sale_recipe')}
                  aria-pressed={finishedType === 'on_sale_recipe'}
                  className={`p-3 rounded-xl border text-left transition-colors flex flex-col justify-between gap-2 ${
                    finishedType === 'on_sale_recipe'
                      ? 'bg-teal-50/70 border-[#0F766E] ring-1 ring-[#0F766E]'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#0F766E]">
                      Tipe B
                    </span>
                    <Flame
                      className={`w-4 h-4 ${
                        finishedType === 'on_sale_recipe'
                          ? 'text-[#0F766E]'
                          : 'text-slate-400'
                      }`}
                    />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Racikan Dadakan
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      Potong bahan baku otomatis saat terjual di Kasir.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectFinishedType('batch_recipe')}
                  aria-pressed={finishedType === 'batch_recipe'}
                  className={`p-3 rounded-xl border text-left transition-colors flex flex-col justify-between gap-2 ${
                    finishedType === 'batch_recipe'
                      ? 'bg-teal-50/70 border-[#0F766E] ring-1 ring-[#0F766E]'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#0F766E]">
                      Tipe C
                    </span>
                    <Factory
                      className={`w-4 h-4 ${
                        finishedType === 'batch_recipe'
                          ? 'text-[#0F766E]'
                          : 'text-slate-400'
                      }`}
                    />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      Produksi Batch
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      Olah bahan baku menjadi stok siap jual via Catat Produksi.
                    </p>
                  </div>
                </button>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="prod-name"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              {itemType === 'raw_material' ? 'Nama Bahan Baku' : 'Nama Produk'}
            </label>
            <input
              id="prod-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                itemType === 'raw_material'
                  ? 'Contoh: Gula Pasir / Biji Kopi Arabica / Cup 16oz'
                  : finishedType === 'on_sale_recipe'
                  ? 'Contoh: Es Kopi Susu Gula Aren / Ayam Geprek'
                  : finishedType === 'batch_recipe'
                  ? 'Contoh: Brownies Panggang / Roti Manis'
                  : 'Contoh: Air Mineral 600ml / Beras 5kg / Keripik Kemasan'
              }
              className="w-full min-h-[44px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="prod-category"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Kategori
              </label>
              <select
                id="prod-category"
                value={categories.includes(category) ? category : categories[0]}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] px-3.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="prod-sku"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Kode SKU / Referensi (Opsional)
              </label>
              <input
                id="prod-sku"
                type="text"
                maxLength={40}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder={
                  itemType === 'raw_material' ? 'Contoh: BHN-GULA' : 'Contoh: PRD-001'
                }
                className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="prod-unit"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {itemType === 'raw_material'
                  ? 'Satuan Terkecil (Pakai Resep)'
                  : 'Satuan Jual'}
              </label>
              <select
                id="prod-unit"
                value={unitOptions.includes(unit) ? unit : unitOptions[0]}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full min-h-[44px] px-3 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              >
                {unitOptions.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="prod-stock"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {itemType === 'raw_material'
                  ? `Stok Bahan (${unit})`
                  : finishedType === 'on_sale_recipe'
                  ? 'Stok Jadi (Auto Bahan Baku)'
                  : finishedType === 'batch_recipe'
                  ? `Stok Hasil Batch (${unit})`
                  : `Stok Awal (${unit})`}
              </label>
              <input
                id="prod-stock"
                type="number"
                required
                min={0}
                max={10000000}
                step="any"
                disabled={
                  itemType === 'finished_product' && finishedType === 'on_sale_recipe'
                }
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full min-h-[44px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E] disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
          </div>

          {/* RECIPE BUILDER (ONLY FOR TIPE B & TIPE C) */}
          {itemType === 'finished_product' && useRecipe && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-4">
              <div className="flex items-start gap-2.5">
                <ChefHat className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {finishedType === 'on_sale_recipe'
                      ? 'Komposisi Resep Racikan Dadakan & HPP Per Porsi'
                      : 'Komposisi Resep Produksi Batch & HPP Otomatis'}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {finishedType === 'on_sale_recipe'
                      ? 'Takaran bahan baku di bawah ini akan otomatis terpotong setiap kali produk terjual di Kasir.'
                      : 'Stok produk jadi ditambah melalui tombol Catat Produksi, dan bahan baku terpotong sesuai resep batch ini.'}
                  </p>
                </div>
              </div>

              {/* Yield & Extra Cost */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Hasil Jadi per Resep ({unit})
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={recipeYield}
                    onChange={(e) => setRecipeYield(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-sm tabular-nums bg-white border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Biaya Kemasan / Tenaga (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={recipeExtraCost}
                    onChange={(e) => setRecipeExtraCost(e.target.value)}
                    placeholder="1500"
                    className="w-full min-h-[40px] px-3 text-sm tabular-nums bg-white border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Basis Biaya Tambahan
                  </label>
                  <select
                    value={recipeCostMode}
                    onChange={(e) =>
                      setRecipeCostMode(e.target.value as RecipeCostMode)
                    }
                    className="w-full min-h-[40px] px-3 text-xs bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="per_unit">Per 1 {unit}</option>
                    <option value="per_batch">Per 1 Batch Resep</option>
                  </select>
                </div>
              </div>

              {/* Recipe Ingredient Rows */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    Komposisi Bahan Baku (untuk{' '}
                    {Math.max(1, Number(recipeYield) || 1)} {unit})
                  </span>
                  <button
                    type="button"
                    disabled={rawMaterials.length === 0}
                    onClick={handleAddRecipeIngredient}
                    className="min-h-[36px] px-3 text-xs font-semibold text-[#0F766E] bg-teal-50 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Bahan</span>
                  </button>
                </div>

                {rawMaterials.length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                    Belum ada data Bahan Baku. Pilih tab &quot;Bahan Baku&quot; di atas terlebih dahulu untuk menambahkan bahan mentah (misal Gula, Kopi, Tepung, Kemasan).
                  </p>
                ) : recipeItems.length === 0 ? (
                  <div className="p-4 border border-dashed border-slate-300 rounded-xl text-center">
                    <button
                      type="button"
                      onClick={handleAddRecipeIngredient}
                      className="min-h-[38px] px-4 text-xs font-semibold bg-[#0F766E] text-white rounded-lg hover:bg-[#115E59]"
                    >
                      + Pilih Bahan Baku Pertama
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recipeItems.map((ing, idx) => {
                      const mat = productMap.get(ing.materialId);
                      const matUnitCost = mat?.costPrice ?? 0;
                      const rowCost = (ing.quantity || 0) * matUnitCost;
                      return (
                        <div
                          key={idx}
                          className="p-2.5 bg-white border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center gap-2.5"
                        >
                          <select
                            aria-label="Pilih bahan baku"
                            value={ing.materialId}
                            onChange={(e) => {
                              const next = rawMaterials.find(
                                (m) => m.id === e.target.value
                              );
                              if (next) {
                                handleUpdateIngredient(idx, {
                                  materialId: next.id,
                                  materialName: next.name,
                                  unit: next.unit,
                                });
                              }
                            }}
                            className="flex-1 min-h-[38px] px-2.5 text-xs bg-white border border-slate-200 rounded-lg"
                          >
                            {rawMaterials.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({formatUnitCostRupiah(m.costPrice ?? 0)}/{m.unit})
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              required
                              value={ing.quantity}
                              onChange={(e) =>
                                handleUpdateIngredient(idx, {
                                  quantity: Number(e.target.value),
                                })
                              }
                              className="w-24 min-h-[38px] px-2.5 text-xs tabular-nums border border-slate-200 rounded-lg"
                            />
                            <span className="text-xs text-slate-500 w-10 truncate">
                              {mat?.unit ?? ing.unit}
                            </span>
                            <span className="text-xs font-semibold text-slate-800 tabular-nums w-20 text-right">
                              {formatRupiah(rowCost)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemoveIngredient(idx)}
                              aria-label="Hapus bahan dari resep"
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Real-time Recipe HPP Calculator Card */}
              <div className="p-3.5 rounded-xl bg-teal-50/80 border border-teal-200 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-700">
                  <span>Modal Bahan Baku / {unit}</span>
                  <span className="tabular-nums font-medium">
                    {formatRupiah(recipeBreakdown.materialCostPerUnit)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span>Biaya Tenaga / Kemasan / {unit}</span>
                  <span className="tabular-nums font-medium">
                    {formatRupiah(recipeBreakdown.extraCostPerUnit)}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-teal-200/80 flex justify-between font-bold text-[#0F766E] text-sm">
                  <span>Total HPP Otomatis / {unit}</span>
                  <span className="tabular-nums">
                    {formatRupiah(recipeBreakdown.unitHpp)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Cost & Price Inputs */}
          {itemType === 'raw_material' ? (
            <div>
              <label
                htmlFor="prod-cost"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Harga Modal per {unit} (Rp)
              </label>
              <input
                id="prod-cost"
                type="number"
                min={0}
                max={1000000000}
                step="any"
                inputMode="decimal"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="Contoh: 16 (untuk Rp 16/gram)"
                className="w-full min-h-[44px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Otomatis diperbarui per satuan terkecil saat Anda mencatat pembelian bahan baku di menu Kulakan.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="prod-cost"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {useRecipe ? 'HPP Otomatis dari Resep (Rp)' : 'Harga Modal / HPP (Rp)'}
                </label>
                <input
                  id="prod-cost"
                  type="number"
                  min={0}
                  max={1000000000}
                  inputMode="numeric"
                  readOnly={useRecipe}
                  value={useRecipe ? String(recipeBreakdown.unitHpp) : costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder="12000"
                  className={`w-full min-h-[44px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E] ${
                    useRecipe ? 'bg-teal-50/50 font-semibold text-[#0F766E]' : ''
                  }`}
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {useRecipe
                    ? 'Terisi otomatis secara real-time dari kalkulator resep.'
                    : 'Terhitung ulang otomatis saat catat pembelian barang.'}
                </p>
              </div>

              <div>
                <label
                  htmlFor="prod-price"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Harga Jual ke Pelanggan (Rp)
                </label>
                <input
                  id="prod-price"
                  type="number"
                  required
                  min={0}
                  max={1000000000}
                  inputMode="numeric"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="18000"
                  className="w-full min-h-[44px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
                {numericPrice > 0 && (
                  <p
                    className={`text-[11px] font-semibold mt-1 tabular-nums ${
                      unitMargin >= 0 ? 'text-[#0F766E]' : 'text-red-700'
                    }`}
                  >
                    Estimasi Keuntungan Bersih: {formatRupiah(unitMargin)} ({marginPct}%)
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
            {product && onDelete ? (
              confirmingDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleConfirmDelete}
                    className="min-h-[44px] px-4 text-xs font-semibold bg-red-600 text-white rounded-xl hover:bg-red-700"
                  >
                    {deleting ? 'Menghapus...' : 'Ya, Hapus Item'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(false)}
                    className="min-h-[44px] px-3 text-xs font-medium border border-slate-200 rounded-xl hover:bg-slate-50"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(true)}
                  className="min-h-[44px] px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-xl transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Hapus Item</span>
                </button>
              )
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 sm:flex-none min-h-[46px] px-4 text-sm font-medium border border-slate-200 rounded-xl hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 sm:flex-none min-h-[46px] px-5 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 transition-colors"
              >
                {saving
                  ? 'Menyimpan...'
                  : product
                  ? 'Simpan Perubahan'
                  : itemType === 'raw_material'
                  ? 'Tambah Bahan Baku'
                  : 'Tambah Produk'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
