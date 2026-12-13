import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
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
} from '../types';
import {
  getAvailablePortionsInCart,
  getProductEffectiveHpp,
  isOnSaleRecipeProduct,
  isRawMaterial,
  roundQty,
} from '../utils/recipeMath';

interface PosCashierViewProps {
  userId: string;
  storeName: string;
  products: StoreProduct[];
  cart: PosCartItem[];
  onAddToCart: (product: StoreProduct) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
}

export function PosCashierView({
  userId,
  storeName,
  products,
  cart,
  onAddToCart,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
}: PosCashierViewProps) {
  const [search, setSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('tunai');
  const [cashInput, setCashInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<PosTransaction | null>(null);

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  // Only sellable finished products appear at Cashier
  const sellableProducts = useMemo(
    () => products.filter((p) => !isRawMaterial(p)),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sellableProducts.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [sellableProducts, search]);

  const totalAmount = useMemo(
    () => cart.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [cart]
  );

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

  const parsedCash = useMemo(() => {
    if (paymentMethod !== 'tunai') return totalAmount;
    const num = Number(cashInput);
    return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
  }, [cashInput, paymentMethod, totalAmount]);

  const changeAmount = Math.max(0, parsedCash - totalAmount);
  const isCashEnough = paymentMethod !== 'tunai' || parsedCash >= totalAmount;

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

    // Aggregate all stock deductions (finished products + raw materials for on_sale items)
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

    // Validate raw material stock for on-sale recipe products
    for (const [matId, qtyNeeded] of rawDeductions.entries()) {
      const mat = productMap.get(matId);
      if (!mat || mat.stock < qtyNeeded) {
        setErrorMsg(
          `Stok bahan baku "${mat?.name ?? 'Bahan'}" tidak mencukupi untuk pesanan ini (butuh ${qtyNeeded} ${mat?.unit ?? ''}, tersedia ${mat?.stock ?? 0} ${mat?.unit ?? ''}).`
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

      const batch = writeBatch(db);
      const txRef = doc(db, 'transactions', txId);

      batch.set(txRef, {
        userId,
        receiptNumber,
        items: txItems,
        totalAmount,
        totalCogs: computedTotalCogs,
        grossProfit: computedGrossProfit,
        cashPaid: paymentMethod === 'tunai' ? parsedCash : totalAmount,
        changeAmount: paymentMethod === 'tunai' ? changeAmount : 0,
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
        totalAmount,
        totalCogs: computedTotalCogs,
        grossProfit: computedGrossProfit,
        cashPaid: paymentMethod === 'tunai' ? parsedCash : totalAmount,
        changeAmount: paymentMethod === 'tunai' ? changeAmount : 0,
        paymentMethod,
      });

      onClearCart();
      setCashInput('');
    } catch (err) {
      setErrorMsg(mapDatabaseErrorMessage(err));
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      {lastReceipt && (
        <div className="bg-emerald-50 border border-emerald-200 shadow-sm rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-950">
                Transaksi #{lastReceipt.receiptNumber} Berhasil ({storeName})
              </p>
              <p className="text-xs text-emerald-800 mt-0.5 tabular-nums">
                Omzet {formatRupiah(lastReceipt.totalAmount)} · HPP{' '}
                {formatRupiah(lastReceipt.totalCogs ?? 0)} · Laba Kotor{' '}
                {formatRupiah(lastReceipt.grossProfit ?? lastReceipt.totalAmount)} · Kembalian{' '}
                {formatRupiah(lastReceipt.changeAmount)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLastReceipt(null)}
            className="min-h-[40px] px-4 text-xs font-semibold text-emerald-900 bg-white border border-emerald-200 rounded-xl hover:bg-emerald-100 transition-colors self-start sm:self-auto"
          >
            Tutup Struk
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk untuk kasir..."
              className="w-full min-h-[46px] pl-10 pr-4 text-sm bg-white border border-slate-200/80 shadow-sm rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
            />
          </div>

          {filteredProducts.length === 0 ? (
            <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-8 text-center text-sm text-slate-500">
              Tidak ada produk yang cocok untuk dijual.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredProducts.map((product) => {
                const inCartQty =
                  cart.find((c) => c.productId === product.id)?.quantity ?? 0;
                const isOnSale = isOnSaleRecipeProduct(product);
                const maxSellable = getAvailablePortionsInCart(product, cart, productMap);
                const canAdd = maxSellable > inCartQty;
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={!canAdd}
                    onClick={() => onAddToCart(product)}
                    className={`text-left p-4 rounded-xl border shadow-sm transition-all min-h-[96px] flex flex-col justify-between ${
                      canAdd
                        ? 'bg-white border-slate-200/80 hover:border-[#0F766E] active:scale-[0.99]'
                        : 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-500 truncate">
                          {product.category}
                          {isOnSale ? ' · Pesan Buat' : ''}
                          {product.sku ? ` · ${product.sku}` : ''}
                        </p>
                        <p className="text-sm font-semibold text-slate-900 line-clamp-1 mt-0.5">
                          {product.name}
                        </p>
                      </div>
                      {inCartQty > 0 && (
                        <span className="text-xs font-semibold text-[#0F766E] tabular-nums shrink-0">
                          {inCartQty}x
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-100">
                      <span className="text-sm font-semibold text-slate-900 tabular-nums">
                        {formatRupiah(product.price)}
                      </span>
                      <span
                        className={`text-xs font-medium tabular-nums ${
                          maxSellable <= 0
                            ? 'text-red-700'
                            : maxSellable <= 5
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {maxSellable <= 0
                          ? isOnSale
                            ? 'Bahan habis'
                            : 'Habis'
                          : isOnSale
                          ? `Bisa buat: ${maxSellable} ${product.unit}`
                          : `Stok: ${maxSellable} ${product.unit}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <form
          onSubmit={handleCheckout}
          className="lg:col-span-5 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-5 lg:sticky lg:top-20"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-[#0F766E]" />
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Keranjang Kasir
              </h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                className="text-xs font-medium text-slate-500 hover:text-red-700 min-h-[36px] px-2"
              >
                Kosongkan
              </button>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2"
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
                Keranjang kasir masih kosong
              </p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Ketuk kartu produk di sebelah kiri untuk mulai menghitung transaksi &amp; HPP otomatis.
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div
                    key={item.productId}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {item.name}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {formatRupiah(item.price)} / {item.unit}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.productId, -1)}
                        aria-label={`Kurangi ${item.name}`}
                        className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-7 text-center text-xs font-semibold tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQty(item.productId, 1)}
                        disabled={(() => {
                          const p = productMap.get(item.productId);
                          if (!p) return item.quantity >= item.maxStock;
                          return item.quantity >= getAvailablePortionsInCart(p, cart, productMap);
                        })()}
                        aria-label={`Tambah ${item.name}`}
                        className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.productId)}
                        aria-label={`Hapus ${item.name}`}
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-slate-600">Total Tagihan</span>
                    <span className="text-xl font-bold text-slate-900 tabular-nums">
                      {formatRupiah(totalAmount)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>HPP Otomatis · Estimasi Laba Kotor</span>
                    <span className="tabular-nums font-medium text-teal-800">
                      {formatRupiah(totalCogs)} · {formatRupiah(totalAmount - totalCogs)}
                    </span>
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-700 mb-2">
                    Metode Pembayaran
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'tunai', label: 'Tunai' },
                        { id: 'qris', label: 'QRIS' },
                        { id: 'transfer', label: 'Transfer' },
                      ] as { id: PosPaymentMethod; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id)}
                        className={`min-h-[42px] text-xs font-semibold rounded-xl border transition-colors ${
                          paymentMethod === m.id
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {paymentMethod === 'tunai' && (
                  <div className="space-y-2.5">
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
                      className="w-full min-h-[44px] px-3.5 text-sm tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setCashInput(String(totalAmount))}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-800 rounded-lg hover:bg-slate-200"
                      >
                        Uang Pas
                      </button>
                      {[20000, 50000, 100000].map((nominal) => (
                        <button
                          key={nominal}
                          type="button"
                          onClick={() => setCashInput(String(nominal))}
                          className="px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-800 rounded-lg hover:bg-slate-200 tabular-nums"
                        >
                          {formatRupiah(nominal)}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-1 text-sm">
                      <span className="text-slate-600">Kembalian</span>
                      <span className="font-semibold text-[#0F766E] tabular-nums">
                        {isCashEnough ? formatRupiah(changeAmount) : 'Kurang'}
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={processing || !isCashEnough}
                  className="w-full min-h-[48px] px-5 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] disabled:bg-slate-300 disabled:cursor-not-allowed transition-colors"
                >
                  {processing ? 'Memproses...' : 'Selesaikan Transaksi'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
