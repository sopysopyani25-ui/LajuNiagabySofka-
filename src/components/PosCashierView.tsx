import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  ChevronRight,
  CreditCard,
  Minus,
  Plus,
  QrCode,
  Receipt,
  Search,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  db,
  formatRupiah,
  mapDatabaseErrorMessage,
} from '../firebase';
import type {
  PosCartItem,
  PosPaymentMethod,
  PosTransaction,
  StoreProduct,
  StoreProfile,
} from '../types';
import {
  getAvailablePortionsInCart,
  getEffectiveLowStockThreshold,
  getProductEffectiveHpp,
  isOnSaleRecipeProduct,
  isRawMaterial,
  roundQty,
} from '../utils/recipeMath';
import { ReceiptModal } from './ReceiptModal';

interface PosCashierViewProps {
  userId: string;
  storeProfile: StoreProfile;
  products: StoreProduct[];
  cart: PosCartItem[];
  onAddToCart: (product: StoreProduct) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
}

function getProductTypeBadge(product: StoreProduct): {
  label: string;
  className: string;
} {
  if (!product.useRecipe) {
    return {
      label: 'Barang Jadi',
      className: 'bg-slate-100 text-slate-700',
    };
  }
  if (isOnSaleRecipeProduct(product)) {
    return {
      label: 'Racikan Dadakan',
      className: 'bg-amber-50 text-amber-800 border border-amber-200/70',
    };
  }
  return {
    label: 'Produksi Batch',
    className: 'bg-teal-50 text-[#0F766E] border border-teal-200/70',
  };
}

export function PosCashierView({
  userId,
  storeProfile,
  products,
  cart,
  onAddToCart,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
}: PosCashierViewProps) {
  const lowStockThreshold = getEffectiveLowStockThreshold(storeProfile);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('tunai');
  const [discountType, setDiscountType] = useState<'nominal' | 'percent'>('nominal');
  const [discountInput, setDiscountInput] = useState('');
  const [cashInput, setCashInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<PosTransaction | null>(null);
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  // Only sellable finished products appear at Cashier
  const sellableProducts = useMemo(
    () => products.filter((p) => !isRawMaterial(p)),
    [products]
  );

  const categories = useMemo(() => {
    const unique = new Set<string>();
    for (const p of sellableProducts) {
      if (p.category.trim()) unique.add(p.category.trim());
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'id'));
  }, [sellableProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sellableProducts.filter((p) => {
      if (selectedCategory !== 'all' && p.category.trim() !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [sellableProducts, selectedCategory, search]);

  const subtotalAmount = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cart]
  );

  const discountAmount = useMemo(() => {
    const raw = Number(discountInput);
    if (!Number.isFinite(raw) || raw <= 0 || subtotalAmount <= 0) return 0;
    if (discountType === 'percent') {
      const pct = Math.min(100, Math.max(0, raw));
      return Math.min(subtotalAmount, Math.round((subtotalAmount * pct) / 100));
    }
    return Math.min(subtotalAmount, Math.round(raw));
  }, [discountInput, discountType, subtotalAmount]);

  const totalAmount = Math.max(0, subtotalAmount - discountAmount);

  const totalCogs = useMemo(
    () =>
      cart.reduce((sum, item) => {
        const liveProd = productMap.get(item.productId);
        const liveCost = liveProd
          ? getProductEffectiveHpp(liveProd, productMap)
          : item.costPrice ?? 0;
        return sum + liveCost * item.quantity;
      }, 0),
    [cart, productMap]
  );

  const cartItemCount = useMemo(
    () => cart.reduce((sum, item) => sum + item.quantity, 0),
    [cart]
  );

  const parsedCash = useMemo(() => {
    if (paymentMethod !== 'tunai') return totalAmount;
    const num = Number(cashInput);
    return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
  }, [cashInput, paymentMethod, totalAmount]);

  const changeAmount = Math.max(0, parsedCash - totalAmount);
  const shortAmount = Math.max(0, totalAmount - parsedCash);
  const isCashEnough = paymentMethod !== 'tunai' || parsedCash >= totalAmount;

  const resetCartInputs = () => {
    onClearCart();
    setCashInput('');
    setDiscountInput('');
    setErrorMsg(null);
    setIsMobileCartOpen(false);
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (cart.length === 0) return;

    if (!navigator.onLine) {
      setErrorMsg('Koneksi internet terputus. Tidak dapat memproses transaksi.');
      return;
    }

    if (paymentMethod === 'tunai' && parsedCash < totalAmount) {
      setErrorMsg('Uang tunai yang diterima kurang dari total tagihan.');
      return;
    }

    // Aggregate all stock deductions (finished products + raw materials for Racikan Dadakan items)
    const finishedDeductions = new Map<string, number>();
    const rawDeductions = new Map<string, number>();

    for (const cartItem of cart) {
      const liveProd = productMap.get(cartItem.productId);
      if (!liveProd) {
        setErrorMsg(`Produk "${cartItem.name}" tidak ditemukan.`);
        return;
      }

      if (isOnSaleRecipeProduct(liveProd)) {
        const yieldVal = Math.max(1, liveProd.recipeYield ?? 1);
        for (const ing of liveProd.recipeItems ?? []) {
          const needed = roundQty((ing.quantity / yieldVal) * cartItem.quantity);
          rawDeductions.set(
            ing.materialId,
            roundQty((rawDeductions.get(ing.materialId) ?? 0) + needed)
          );
        }
      } else {
        finishedDeductions.set(
          liveProd.id,
          roundQty((finishedDeductions.get(liveProd.id) ?? 0) + cartItem.quantity)
        );
      }
    }

    // Validate finished goods stock
    for (const [prodId, qtyNeeded] of finishedDeductions.entries()) {
      const prod = productMap.get(prodId);
      if (!prod || prod.stock < qtyNeeded) {
        setErrorMsg(
          `Stok "${prod?.name ?? 'Produk'}" tidak mencukupi (tersisa ${prod?.stock ?? 0} ${prod?.unit ?? ''}).`
        );
        return;
      }
    }

    // Validate raw material stock for Racikan Dadakan products
    for (const [matId, qtyNeeded] of rawDeductions.entries()) {
      const mat = productMap.get(matId);
      if (!mat || mat.stock < qtyNeeded) {
        setErrorMsg(
          `Stok bahan baku "${mat?.name ?? 'Bahan'}" tidak mencukupi (butuh ${qtyNeeded} ${mat?.unit ?? ''}, tersedia ${mat?.stock ?? 0} ${mat?.unit ?? ''}).`
        );
        return;
      }
    }

    setProcessing(true);
    try {
      const rand = Math.floor(1000 + Math.random() * 9000);
      const receiptNumber = `TRX-${new Date().getFullYear()}-${rand}`;
      const txId = `tx-${Date.now()}-${rand}`;

      const txItems = cart.slice(0, 30).map((item) => {
        const liveProd = productMap.get(item.productId);
        const unitCost = liveProd
          ? getProductEffectiveHpp(liveProd, productMap)
          : item.costPrice ?? 0;
        const subtotal = item.price * item.quantity;
        const cogsSubtotal = unitCost * item.quantity;
        return {
          productId: item.productId,
          name: item.name,
          unit: item.unit,
          quantity: item.quantity,
          unitPrice: item.price,
          unitCost,
          subtotal,
          cogsSubtotal,
        };
      });

      const computedTotalCogs = txItems.reduce((s, i) => s + i.cogsSubtotal, 0);
      const computedGrossProfit = totalAmount - computedTotalCogs;
      const finalCashPaid = paymentMethod === 'tunai' ? parsedCash : totalAmount;
      const finalChange = paymentMethod === 'tunai' ? changeAmount : 0;

      const batch = writeBatch(db);
      const txRef = doc(db, 'transactions', txId);

      batch.set(txRef, {
        userId,
        receiptNumber,
        items: txItems,
        subtotalAmount,
        discountAmount,
        totalAmount,
        totalCogs: computedTotalCogs,
        grossProfit: computedGrossProfit,
        cashPaid: finalCashPaid,
        changeAmount: finalChange,
        paymentMethod,
        createdAt: serverTimestamp(),
      });

      for (const [prodId, deductQty] of finishedDeductions.entries()) {
        const liveProd = productMap.get(prodId);
        if (liveProd) {
          batch.update(doc(db, 'products', prodId), {
            stock: Math.max(0, roundQty(liveProd.stock - deductQty)),
            updatedAt: serverTimestamp(),
          });
        }
      }

      for (const [matId, deductQty] of rawDeductions.entries()) {
        const liveMat = productMap.get(matId);
        if (liveMat) {
          batch.update(doc(db, 'products', matId), {
            stock: Math.max(0, roundQty(liveMat.stock - deductQty)),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();

      setLastReceipt({
        id: txId,
        userId,
        receiptNumber,
        items: txItems,
        subtotalAmount,
        discountAmount,
        totalAmount,
        totalCogs: computedTotalCogs,
        grossProfit: computedGrossProfit,
        cashPaid: finalCashPaid,
        changeAmount: finalChange,
        paymentMethod,
        createdAt: new Date(),
      });

      resetCartInputs();
    } catch (err) {
      setErrorMsg(mapDatabaseErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  const renderCartFormContent = () => (
    <form onSubmit={handleCheckout} className="flex flex-col h-full space-y-4">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
            <ShoppingCart className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
              Keranjang Belanja
            </h2>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {cartItemCount > 0 ? `${cartItemCount} item dipilih` : 'Belum ada item'}
            </p>
          </div>
        </div>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={resetCartInputs}
            className="text-xs font-semibold text-slate-500 hover:text-red-700 min-h-[36px] px-2.5 rounded-lg hover:bg-red-50 transition-colors"
          >
            Kosongkan
          </button>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2 shrink-0"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {cart.length === 0 ? (
        <div className="py-10 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center mx-auto">
            <Receipt className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-slate-800">
            Keranjang masih kosong
          </p>
          <p className="text-xs text-slate-500 max-w-xs mx-auto">
            Ketuk kartu produk di sebelah kiri untuk menambahkan pesanan dan menghitung kembalian otomatis.
          </p>
        </div>
      ) : (
        <>
          {/* Cart Items */}
          <div className="divide-y divide-slate-100 max-h-56 lg:max-h-64 overflow-y-auto pr-1">
            {cart.map((item) => {
              const liveProd = productMap.get(item.productId);
              const maxAllowed = liveProd
                ? getAvailablePortionsInCart(liveProd, cart, productMap)
                : item.maxStock;
              return (
                <div
                  key={item.productId}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                      {item.name}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {formatRupiah(item.price)} × {item.quantity} ={' '}
                      <span className="font-semibold text-slate-800">
                        {formatRupiah(item.price * item.quantity)}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateQty(item.productId, -1)}
                      aria-label={`Kurangi ${item.name}`}
                      className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 active:scale-95"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center text-xs font-bold tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateQty(item.productId, 1)}
                      disabled={item.quantity >= maxAllowed}
                      aria-label={`Tambah ${item.name}`}
                      className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-35 active:scale-95"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.productId)}
                      aria-label={`Hapus ${item.name}`}
                      className="w-8 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Discount & Totals */}
          <div className="pt-3 border-t border-slate-200 space-y-3.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="pos-discount-input"
                  className="text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Tag className="w-3.5 h-3.5 text-slate-400" />
                  <span>Diskon</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountType('nominal');
                        setDiscountInput('');
                      }}
                      className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                        discountType === 'nominal'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      Rp
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDiscountType('percent');
                        setDiscountInput('');
                      }}
                      className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                        discountType === 'percent'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-500'
                      }`}
                    >
                      %
                    </button>
                  </div>
                  <input
                    id="pos-discount-input"
                    type="number"
                    min={0}
                    max={discountType === 'percent' ? 100 : subtotalAmount}
                    inputMode="numeric"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    placeholder="0"
                    className="w-28 min-h-[38px] px-2.5 text-right text-xs font-semibold tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums pt-1">
                <span>Subtotal</span>
                <span>{formatRupiah(subtotalAmount)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex items-center justify-between text-xs text-red-700 tabular-nums">
                  <span>Potongan Diskon</span>
                  <span>-{formatRupiah(discountAmount)}</span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="text-sm font-semibold text-slate-800">Total Tagihan</span>
                <span className="text-xl font-bold text-slate-900 tabular-nums">
                  {formatRupiah(totalAmount)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>HPP Otomatis · Est. Laba Kotor</span>
                <span className="tabular-nums font-semibold text-[#0F766E]">
                  {formatRupiah(totalCogs)} · {formatRupiah(totalAmount - totalCogs)}
                </span>
              </div>
            </div>

            {/* Payment Method */}
            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">
                Metode Pembayaran
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'tunai', label: 'Tunai', icon: Banknote },
                    { id: 'qris', label: 'QRIS', icon: QrCode },
                    { id: 'transfer', label: 'Transfer', icon: CreditCard },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id)}
                      className={`min-h-[42px] px-2 text-xs font-semibold rounded-xl border transition-colors inline-flex items-center justify-center gap-1.5 ${
                        active
                          ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cash Received & Change Calculator */}
            {paymentMethod === 'tunai' ? (
              <div className="space-y-2.5 bg-slate-50 border border-slate-200/80 rounded-xl p-3">
                <label
                  htmlFor="cash-paid-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Uang Diterima (Rp)
                </label>
                <input
                  id="cash-paid-input"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={cashInput}
                  onChange={(e) => setCashInput(e.target.value)}
                  placeholder={String(totalAmount)}
                  className="w-full min-h-[44px] px-3.5 text-sm font-semibold tabular-nums bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                />
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCashInput(String(totalAmount))}
                    className="px-2.5 py-1.5 text-[11px] font-semibold bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-teal-50 hover:border-teal-300"
                  >
                    Uang Pas
                  </button>
                  {[20000, 50000, 100000].map((nominal) => (
                    <button
                      key={nominal}
                      type="button"
                      onClick={() => setCashInput(String(nominal))}
                      className="px-2.5 py-1.5 text-[11px] font-semibold bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-teal-50 hover:border-teal-300 tabular-nums"
                    >
                      {formatRupiah(nominal)}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/80 text-sm">
                  <span className="text-xs font-medium text-slate-600">
                    {isCashEnough ? 'Kembalian' : 'Uang Kurang'}
                  </span>
                  <span
                    className={`font-bold tabular-nums ${
                      isCashEnough ? 'text-[#0F766E]' : 'text-red-700'
                    }`}
                  >
                    {isCashEnough ? formatRupiah(changeAmount) : formatRupiah(shortAmount)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200/70 text-xs text-teal-900 flex items-center justify-between gap-2">
                <span>Tagihan {paymentMethod === 'qris' ? 'QRIS' : 'Transfer'} Pas</span>
                <span className="font-bold tabular-nums">{formatRupiah(totalAmount)}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={processing || !isCashEnough}
              className="w-full min-h-[48px] px-5 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors shadow-sm"
            >
              {processing ? 'Memproses...' : `Bayar & Cetak Struk · ${formatRupiah(totalAmount)}`}
            </button>
          </div>
        </>
      )}
    </form>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Real-time Search + Category Filter + Responsive Product Grid */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-3.5 sm:p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama produk, kategori, atau SKU..."
                className="w-full min-h-[44px] pl-10 pr-9 text-sm bg-slate-50 border border-slate-200/80 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Hapus pencarian"
                  className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-700 absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {categories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`min-h-[36px] px-3.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    selectedCategory === 'all'
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  Semua ({sellableProducts.length})
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[36px] px-3.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                      selectedCategory === cat
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filteredProducts.length === 0 ? (
            <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-10 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                Produk tidak ditemukan
              </p>
              <p className="text-xs text-slate-500">
                Coba ganti kata kunci pencarian atau pilih kategori lain.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((product) => {
                const inCartQty =
                  cart.find((c) => c.productId === product.id)?.quantity ?? 0;
                const isOnSale = isOnSaleRecipeProduct(product);
                const maxSellableTotal = getAvailablePortionsInCart(
                  product,
                  cart,
                  productMap
                );
                const remainingAddable = Math.max(0, maxSellableTotal - inCartQty);
                const isOutTotal = maxSellableTotal <= 0;
                const canAdd = remainingAddable > 0;
                const badge = getProductTypeBadge(product);

                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={!canAdd}
                    onClick={() => onAddToCart(product)}
                    className={`text-left p-3.5 sm:p-4 rounded-xl border shadow-sm transition-all min-h-[132px] flex flex-col justify-between gap-2.5 ${
                      canAdd
                        ? 'bg-white border-slate-200/90 hover:border-[#0F766E] hover:shadow-md active:scale-[0.98]'
                        : 'bg-slate-100/90 border-slate-200 opacity-70 cursor-not-allowed'
                    } ${inCartQty > 0 ? 'ring-1 ring-[#0F766E]/40 border-[#0F766E]' : ''}`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold truncate max-w-[120px] ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {inCartQty > 0 && (
                          <span className="rounded-md bg-[#0F766E] text-white px-1.5 py-0.5 text-[10px] font-bold tabular-nums shrink-0">
                            {inCartQty}x
                          </span>
                        )}
                      </div>

                      <div>
                        <p className="text-xs sm:text-sm font-semibold text-slate-900 line-clamp-2 leading-snug">
                          {product.name}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {product.category}
                        </p>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-end justify-between gap-1.5">
                      <span className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums truncate">
                        {formatRupiah(product.price)}
                      </span>
                      {isOutTotal ? (
                        <span className="rounded-md bg-red-100 text-red-700 px-1.5 py-0.5 text-[10px] font-bold shrink-0">
                          Habis
                        </span>
                      ) : !canAdd ? (
                        <span className="rounded-md bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold shrink-0">
                          Maks.
                        </span>
                      ) : (
                        <span
                          className={`text-[10px] sm:text-[11px] font-medium tabular-nums shrink-0 ${
                            remainingAddable <= lowStockThreshold
                              ? 'text-amber-700 font-semibold'
                              : 'text-slate-500'
                          }`}
                        >
                          {isOnSale ? 'Sisa ' : 'Stok '}
                          {remainingAddable}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Sticky Desktop Cart Panel */}
        <aside className="hidden lg:block lg:col-span-4 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 lg:sticky lg:top-20">
          {renderCartFormContent()}
        </aside>
      </div>

      {/* Mobile Floating Cart Trigger Bar (positioned cleanly above Bottom Navigation Bar) */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-[72px] left-3 right-3 z-20 print:hidden">
          <button
            type="button"
            onClick={() => setIsMobileCartOpen(true)}
            className="w-full min-h-[50px] px-4 bg-[#0F766E] hover:bg-[#115E59] text-white rounded-xl shadow-lg shadow-slate-900/15 flex items-center justify-between gap-3 active:scale-[0.99] transition-transform"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                <ShoppingCart className="w-4 h-4" />
              </div>
              <div className="text-left min-w-0">
                <p className="text-xs font-semibold truncate">
                  {cartItemCount} Item di Keranjang
                </p>
                <p className="text-sm font-bold tabular-nums">
                  {formatRupiah(totalAmount)}
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold inline-flex items-center gap-1 shrink-0 bg-white/15 px-3 py-1.5 rounded-lg">
              <span>Bayar</span>
              <ChevronRight className="w-4 h-4" />
            </span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Sheet Cart Drawer */}
      {isMobileCartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Keranjang Kasir"
          className="lg:hidden fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs flex items-end"
        >
          <div className="w-full bg-white rounded-t-3xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="pt-2.5 pb-1 px-4 flex items-center justify-between shrink-0">
              <span className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto" />
              <button
                type="button"
                onClick={() => setIsMobileCartOpen(false)}
                aria-label="Tutup keranjang"
                className="w-9 h-9 rounded-full text-slate-500 hover:bg-slate-100 flex items-center justify-center absolute right-3 top-2.5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 pb-6 pt-2">
              {renderCartFormContent()}
            </div>
          </div>
        </div>
      )}

      {/* Digital Receipt + Bluetooth 58mm + WhatsApp Modal */}
      <ReceiptModal
        receipt={lastReceipt}
        storeProfile={storeProfile}
        onNewTransaction={() => {
          setLastReceipt(null);
          resetCartInputs();
        }}
      />
    </div>
  );
}
