import { useEffect, useState } from 'react';
import { AlertCircle, Trash2, X } from 'lucide-react';
import { formatRupiah } from '../firebase';
import type { StoreProduct } from '../types';

interface ProductModalProps {
  isOpen: boolean;
  product: StoreProduct | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    sku: string;
    category: string;
    price: number;
    costPrice: number;
    stock: number;
    unit: string;
  }) => Promise<void>;
  onDelete?: (productId: string) => Promise<void>;
}

const DEFAULT_CATEGORIES = [
  'Makanan & Minuman',
  'Sembako',
  'Kebutuhan Harian',
  'Kue & Roti',
  'Fashion',
  'Lainnya',
];

const UNIT_SUGGESTIONS = ['pcs', 'pack', 'kg', 'botol', 'bungkus', 'box', 'porsi'];

export function ProductModal({
  isOpen,
  product,
  onClose,
  onSave,
  onDelete,
}: ProductModalProps) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [category, setCategory] = useState(DEFAULT_CATEGORIES[0]);
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [stock, setStock] = useState('');
  const [unit, setUnit] = useState('pcs');

  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setConfirmingDelete(false);
    if (product) {
      setName(product.name);
      setSku(product.sku || '');
      setCategory(product.category || DEFAULT_CATEGORIES[0]);
      setPrice(String(product.price));
      setCostPrice(String(product.costPrice ?? 0));
      setStock(String(product.stock));
      setUnit(product.unit || 'pcs');
    } else {
      setName('');
      setSku('');
      setCategory(DEFAULT_CATEGORIES[0]);
      setPrice('');
      setCostPrice('');
      setStock('10');
      setUnit('pcs');
    }
  }, [isOpen, product]);

  if (!isOpen) return null;

  const numericPrice = Number(price) || 0;
  const numericCost = Number(costPrice) || 0;
  const unitMargin = numericPrice - numericCost;
  const marginPct = numericPrice > 0 ? Math.round((unitMargin / numericPrice) * 100) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = name.trim();
    const cleanSku = sku.trim();
    const cleanCategory = category.trim();
    const cleanUnit = unit.trim();
    const parsedPrice = Number(price);
    const parsedCost = costPrice.trim() === '' ? 0 : Number(costPrice);
    const parsedStock = Number(stock);

    if (cleanName.length < 1 || cleanName.length > 100) {
      setErrorMsg('Nama produk wajib diisi (maksimal 100 karakter).');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 1000000000) {
      setErrorMsg('Harga jual harus berupa angka valid (0 – 1.000.000.000).');
      return;
    }
    if (!Number.isFinite(parsedCost) || parsedCost < 0 || parsedCost > 1000000000) {
      setErrorMsg('Harga modal / HPP harus berupa angka valid minimal 0.');
      return;
    }
    if (!Number.isFinite(parsedStock) || parsedStock < 0 || parsedStock > 1000000) {
      setErrorMsg('Stok produk harus berupa angka valid minimal 0.');
      return;
    }
    if (cleanUnit.length < 1 || cleanUnit.length > 20) {
      setErrorMsg('Satuan wajib diisi (contoh: pcs, kg, botol).');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        name: cleanName,
        sku: cleanSku.slice(0, 40),
        category: cleanCategory.slice(0, 50),
        price: Math.round(parsedPrice),
        costPrice: Math.round(parsedCost),
        stock: Math.round(parsedStock),
        unit: cleanUnit,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan produk.');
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
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus produk.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />

        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <h2
            id="product-modal-title"
            className="font-display text-xl font-semibold text-slate-900"
          >
            {product ? 'Ubah Produk & HPP' : 'Tambah Produk Baru'}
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

          <div>
            <label
              htmlFor="prod-name"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Nama Produk
            </label>
            <input
              id="prod-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Kopi Susu Gula Aren 250ml"
              className="w-full min-h-[46px] px-3.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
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
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[46px] px-3.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                {DEFAULT_CATEGORIES.map((cat) => (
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
                Kode SKU / Barcode (Opsional)
              </label>
              <input
                id="prod-sku"
                type="text"
                maxLength={40}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Contoh: KPI-001"
                className="w-full min-h-[46px] px-3.5 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="prod-cost"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Harga Modal / HPP Rata-rata (Rp)
              </label>
              <input
                id="prod-cost"
                type="number"
                min={0}
                max={1000000000}
                inputMode="numeric"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="12000"
                className="w-full min-h-[46px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Terhitung ulang otomatis saat catat pembelian barang.
              </p>
            </div>

            <div>
              <label
                htmlFor="prod-price"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Harga Jual (Rp)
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
                className="w-full min-h-[46px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
              {numericPrice > 0 && (
                <p
                  className={`text-[11px] font-medium mt-1 tabular-nums ${
                    unitMargin >= 0 ? 'text-teal-800' : 'text-red-700'
                  }`}
                >
                  Estimasi Margin: {formatRupiah(unitMargin)} ({marginPct}%)
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="prod-stock"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Stok Saat Ini
              </label>
              <input
                id="prod-stock"
                type="number"
                required
                min={0}
                max={1000000}
                inputMode="numeric"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full min-h-[46px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div>
              <label
                htmlFor="prod-unit"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Satuan
              </label>
              <select
                id="prod-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full min-h-[46px] px-3 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                {UNIT_SUGGESTIONS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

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
                    {deleting ? 'Menghapus...' : 'Ya, Hapus Produk'}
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
                  <span>Hapus Produk</span>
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
                className="flex-1 sm:flex-none min-h-[46px] px-5 bg-teal-800 text-white text-sm font-semibold rounded-xl hover:bg-teal-900 disabled:bg-slate-300 transition-colors"
              >
                {saving ? 'Menyimpan...' : product ? 'Simpan Perubahan' : 'Tambah Produk'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
