import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  BarChart3,
  Calculator,
  Edit3,
  LogOut,
  Minus,
  Package,
  PackagePlus,
  Plus,
  Search,
  Store,
  WifiOff,
} from 'lucide-react';
import {
  db,
  formatRupiah,
  handleFirestoreError,
  logoutUser,
  mapDatabaseErrorMessage,
  OperationType,
} from '../firebase';
import type {
  PosCartItem,
  PosTransaction,
  StoreExpense,
  StoreProduct,
  StoreProfile,
  StorePurchase,
} from '../types';
import { ProductModal } from './ProductModal';
import { PosCashierView } from './PosCashierView';
import { PurchasesView } from './PurchasesView';
import { FinancialReportsView } from './FinancialReportsView';

interface DashboardAppProps {
  user: User;
  profile: StoreProfile;
  isOffline: boolean;
}

type ActiveTab = 'produk' | 'kasir' | 'pembelian' | 'laporan';

export function DashboardApp({ user, profile, isOffline }: DashboardAppProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('produk');
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [transactions, setTransactions] = useState<PosTransaction[]>([]);
  const [purchases, setPurchases] = useState<StorePurchase[]>([]);
  const [expenses, setExpenses] = useState<StoreExpense[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low'>('all');

  // Product Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<StoreProduct | null>(null);

  // POS Cart state
  const [posCart, setPosCart] = useState<PosCartItem[]>([]);

  // Strict Data Isolation: Query strictly scoped to user.uid
  useEffect(() => {
    setLoadingProducts(true);
    const prodQuery = query(
      collection(db, 'products'),
      where('userId', '==', user.uid),
      limit(100)
    );

    const unsubProducts = onSnapshot(
      prodQuery,
      (snapshot) => {
        const list: StoreProduct[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StoreProduct, 'id'>),
          }))
          .sort((a, b) => {
            const ta =
              (a.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            const tb =
              (b.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            return tb - ta;
          });
        setProducts(list);
        setLoadingProducts(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'products');
      }
    );

    const txQuery = query(
      collection(db, 'transactions'),
      where('userId', '==', user.uid),
      limit(100)
    );

    const unsubTx = onSnapshot(
      txQuery,
      (snapshot) => {
        const list: PosTransaction[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PosTransaction, 'id'>),
          }))
          .sort((a, b) => {
            const ta =
              (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            const tb =
              (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            return tb - ta;
          });
        setTransactions(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'transactions');
      }
    );

    const purchasesQuery = query(
      collection(db, 'purchases'),
      where('userId', '==', user.uid),
      limit(100)
    );

    const unsubPurchases = onSnapshot(
      purchasesQuery,
      (snapshot) => {
        const list: StorePurchase[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StorePurchase, 'id'>),
          }))
          .sort((a, b) => {
            const ta =
              (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            const tb =
              (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            return tb - ta;
          });
        setPurchases(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'purchases');
      }
    );

    const expensesQuery = query(
      collection(db, 'expenses'),
      where('userId', '==', user.uid),
      limit(100)
    );

    const unsubExpenses = onSnapshot(
      expensesQuery,
      (snapshot) => {
        const list: StoreExpense[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StoreExpense, 'id'>),
          }))
          .sort((a, b) => {
            const ta =
              (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            const tb =
              (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() ??
              Date.now();
            return tb - ta;
          });
        setExpenses(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'expenses');
      }
    );

    return () => {
      unsubProducts();
      unsubTx();
      unsubPurchases();
      unsubExpenses();
    };
  }, [user.uid]);

  const metrics = useMemo(() => {
    const totalProducts = products.length;
    const inventoryCostValue = products.reduce(
      (sum, p) => sum + p.stock * (p.costPrice ?? 0),
      0
    );
    const lowStockCount = products.filter((p) => p.stock <= 5).length;
    const totalSales = transactions.reduce((sum, tx) => sum + tx.totalAmount, 0);
    return { totalProducts, inventoryCostValue, lowStockCount, totalSales };
  }, [products, transactions]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'low' && p.stock > 5) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [products, searchTerm, stockFilter]);

  const posCartCount = posCart.reduce((s, item) => s + item.quantity, 0);

  const handleSaveProduct = async (payload: {
    name: string;
    sku: string;
    category: string;
    price: number;
    costPrice: number;
    stock: number;
    unit: string;
  }) => {
    try {
      if (editingProduct) {
        await updateDoc(doc(db, 'products', editingProduct.id), {
          name: payload.name,
          sku: payload.sku,
          category: payload.category,
          price: payload.price,
          costPrice: payload.costPrice,
          stock: payload.stock,
          unit: payload.unit,
          updatedAt: serverTimestamp(),
        });
      } else {
        const newId = `prd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'products', newId), {
          userId: user.uid,
          name: payload.name,
          sku: payload.sku,
          category: payload.category,
          price: payload.price,
          costPrice: payload.costPrice,
          stock: payload.stock,
          unit: payload.unit,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      throw new Error(mapDatabaseErrorMessage(err));
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    try {
      await deleteDoc(doc(db, 'products', productId));
      setPosCart((prev) => prev.filter((c) => c.productId !== productId));
    } catch (err) {
      throw new Error(mapDatabaseErrorMessage(err));
    }
  };

  const handleQuickAdjustStock = async (product: StoreProduct, delta: number) => {
    setActionError(null);
    const nextStock = product.stock + delta;
    if (nextStock < 0) return;
    try {
      await updateDoc(doc(db, 'products', product.id), {
        stock: nextStock,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setActionError(mapDatabaseErrorMessage(err));
    }
  };

  const handleAddToPosCart = (product: StoreProduct) => {
    if (product.stock <= 0) return;
    setPosCart((prev) => {
      const existing = prev.find((c) => c.productId === product.id);
      if (existing) {
        if (existing.quantity >= product.stock) return prev;
        return prev.map((c) =>
          c.productId === product.id
            ? {
                ...c,
                quantity: c.quantity + 1,
                maxStock: product.stock,
                costPrice: product.costPrice ?? 0,
              }
            : c
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          price: product.price,
          costPrice: product.costPrice ?? 0,
          unit: product.unit,
          quantity: 1,
          maxStock: product.stock,
        },
      ];
    });
  };

  const handleUpdatePosQty = (productId: string, delta: number) => {
    setPosCart((prev) =>
      prev
        .map((c) =>
          c.productId === productId ? { ...c, quantity: c.quantity + delta } : c
        )
        .filter((c) => c.quantity > 0)
    );
  };

  const handleUpdateStoreProfile = async (newStoreName: string) => {
    try {
      await updateDoc(doc(db, 'profiles', user.uid), {
        storeName: newStoreName,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      throw new Error(mapDatabaseErrorMessage(err));
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-24 md:pb-12">
      {/* Compact Sticky Top Header (h-14 = 56px, respects 15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 print:hidden">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
          {/* Zone 1: Store Name */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-800 text-white flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-semibold text-slate-900 truncate">
              {profile.storeName}
            </span>
          </div>

          {/* Zone 2: Desktop Navigation */}
          <nav
            aria-label="Navigasi dashboard"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveTab('produk')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'produk'
                  ? 'text-teal-800 border-teal-800'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              Produk &amp; Stok ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('kasir')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'kasir'
                  ? 'text-teal-800 border-teal-800'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              Kasir {posCartCount > 0 ? `(${posCartCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pembelian')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'pembelian'
                  ? 'text-teal-800 border-teal-800'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              Pembelian &amp; Beban
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('laporan')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'laporan'
                  ? 'text-teal-800 border-teal-800'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              Laporan Keuangan
            </button>
          </nav>

          {/* Zone 3: Logout Action */}
          <button
            type="button"
            onClick={() => logoutUser()}
            className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 sm:pt-8 space-y-6">
        {isOffline && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5"
          >
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>Koneksi terputus. Perubahan akan tertunda hingga jaringan pulih.</span>
          </div>
        )}

        {actionError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="font-semibold underline"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Store Summary KPI Strip */}
        <section
          aria-label="Ringkasan toko"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <p className="text-xs text-slate-500">Total Produk</p>
            <p className="font-display text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {metrics.totalProducts}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <p className="text-xs text-slate-500">Nilai Aset Modal (HPP)</p>
            <p className="font-display text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-1 truncate">
              {formatRupiah(metrics.inventoryCostValue)}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <p className="text-xs text-slate-500">Stok Menipis (&le;5)</p>
            <p
              className={`font-display text-2xl font-bold tabular-nums mt-1 ${
                metrics.lowStockCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {metrics.lowStockCount}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <p className="text-xs text-slate-500">Total Penjualan</p>
            <p className="font-display text-xl sm:text-2xl font-bold text-teal-800 tabular-nums mt-1 truncate">
              {formatRupiah(metrics.totalSales)}
            </p>
          </div>
        </section>

        {/* TAB 1: PRODUK & STOK */}
        {activeTab === 'produk' && (
          <section className="space-y-5">
            {/* Search, Filter & Add CTA */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-1 items-center gap-2.5">
                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Cari produk atau SKU..."
                    className="w-full min-h-[44px] pl-10 pr-3.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => setStockFilter('all')}
                    className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg transition-colors ${
                      stockFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockFilter('low')}
                    className={`min-h-[36px] px-3 text-xs font-semibold rounded-lg transition-colors ${
                      stockFilter === 'low'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Menipis
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingProduct(null);
                  setIsModalOpen(true);
                }}
                className="min-h-[46px] px-5 bg-teal-800 text-white text-sm font-semibold rounded-xl hover:bg-teal-900 transition-colors inline-flex items-center justify-center gap-2 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Produk</span>
              </button>
            </div>

            {loadingProducts ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-44 bg-white border border-slate-200 rounded-2xl animate-pulse"
                  />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
                <Package className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                <h2 className="font-display text-xl font-semibold text-slate-900 mb-1">
                  {products.length === 0
                    ? `Belum ada produk di ${profile.storeName}`
                    : 'Produk tidak ditemukan'}
                </h2>
                <p className="text-sm text-slate-500 max-w-sm mx-auto mb-5">
                  {products.length === 0
                    ? 'Tambahkan produk pertama Anda untuk mulai mencatat stok barang dan melayani transaksi kasir.'
                    : 'Coba ubah kata kunci pencarian atau filter stok.'}
                </p>
                {products.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(null);
                      setIsModalOpen(true);
                    }}
                    className="min-h-[46px] px-5 bg-teal-800 text-white text-sm font-semibold rounded-xl hover:bg-teal-900 inline-flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah Produk Pertama</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredProducts.map((product) => {
                  const isLow = product.stock > 0 && product.stock <= 5;
                  const isOut = product.stock <= 0;
                  return (
                    <article
                      key={product.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                          <span className="truncate">
                            {product.category}
                            {product.sku ? ` · ${product.sku}` : ''}
                          </span>
                          <span
                            className={`font-semibold whitespace-nowrap ${
                              isOut
                                ? 'text-red-700'
                                : isLow
                                ? 'text-amber-700'
                                : 'text-teal-800'
                            }`}
                          >
                            {isOut
                              ? 'Stok Habis'
                              : isLow
                              ? `Menipis (${product.stock})`
                              : `Stok ${product.stock} ${product.unit}`}
                          </span>
                        </div>

                        <h3 className="text-base font-semibold text-slate-900 leading-snug mb-1">
                          {product.name}
                        </h3>

                        <p className="text-lg font-bold text-slate-900 tabular-nums">
                          {formatRupiah(product.price)}
                          <span className="text-xs font-normal text-slate-500 ml-1">
                            / {product.unit}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                          Modal (HPP): {formatRupiah(product.costPrice ?? 0)}
                        </p>
                      </div>

                      <div className="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-2">
                        {/* Quick Stock Steppers (44x44px hitboxes) */}
                        <div className="inline-flex items-center border border-slate-200 rounded-xl">
                          <button
                            type="button"
                            disabled={product.stock <= 0}
                            onClick={() => handleQuickAdjustStock(product, -1)}
                            aria-label={`Kurangi stok ${product.name}`}
                            className="w-11 h-11 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="w-9 text-center text-xs font-semibold tabular-nums">
                            {product.stock}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleQuickAdjustStock(product, 1)}
                            aria-label={`Tambah stok ${product.name}`}
                            className="w-11 h-11 flex items-center justify-center text-slate-700 hover:bg-slate-50"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(product);
                              setIsModalOpen(true);
                            }}
                            aria-label={`Edit ${product.name}`}
                            className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Ubah</span>
                          </button>

                          <button
                            type="button"
                            disabled={isOut}
                            onClick={() => {
                              handleAddToPosCart(product);
                              setActiveTab('kasir');
                            }}
                            className="min-h-[44px] px-3.5 text-xs font-semibold bg-teal-800 text-white rounded-xl hover:bg-teal-900 disabled:bg-slate-200 disabled:text-slate-500 transition-colors whitespace-nowrap"
                          >
                            + Kasir
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: KASIR (POS) */}
        {activeTab === 'kasir' && (
          <PosCashierView
            userId={user.uid}
            storeName={profile.storeName}
            products={products}
            cart={posCart}
            onAddToCart={handleAddToPosCart}
            onUpdateQty={handleUpdatePosQty}
            onRemoveItem={(pid) =>
              setPosCart((prev) => prev.filter((c) => c.productId !== pid))
            }
            onClearCart={() => setPosCart([])}
          />
        )}

        {/* TAB 3: PEMBELIAN & BIAYA OPERASIONAL */}
        {activeTab === 'pembelian' && (
          <PurchasesView
            userId={user.uid}
            products={products}
            purchases={purchases}
            expenses={expenses}
          />
        )}

        {/* TAB 4: LAPORAN KEUANGAN LENGKAP & PENGATURAN TOKO */}
        {activeTab === 'laporan' && (
          <FinancialReportsView
            profile={profile}
            products={products}
            transactions={transactions}
            purchases={purchases}
            expenses={expenses}
            onUpdateStoreProfile={handleUpdateStoreProfile}
          />
        )}
      </main>

      <footer className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-4 text-center sm:text-left print:hidden">
        <div className="border-t border-slate-200 pt-5 flex flex-col sm:flex-row items-center justify-between gap-1 text-xs text-slate-500">
          <span className="font-display font-semibold text-slate-800">
            LajuNiagabySofka
          </span>
          <span>Temani usahamu bertumbuh</span>
        </div>
      </footer>

      {/* Fixed Mobile Bottom Navigation Bar (64px height, thumb-zone ergonomics) */}
      <nav
        aria-label="Navigasi bawah seluler"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 print:hidden"
      >
        <button
          type="button"
          onClick={() => setActiveTab('produk')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'produk' ? 'text-teal-800' : 'text-slate-500'
          }`}
        >
          <Package className="w-5 h-5" />
          <span className="text-[11px] font-semibold mt-0.5">Produk</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('kasir')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'kasir' ? 'text-teal-800' : 'text-slate-500'
          }`}
        >
          <Calculator className="w-5 h-5" />
          <span className="text-[11px] font-semibold mt-0.5">
            Kasir {posCartCount > 0 ? `(${posCartCount})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('pembelian')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'pembelian' ? 'text-teal-800' : 'text-slate-500'
          }`}
        >
          <PackagePlus className="w-5 h-5" />
          <span className="text-[11px] font-semibold mt-0.5">Pembelian</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('laporan')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'laporan' ? 'text-teal-800' : 'text-slate-500'
          }`}
        >
          <BarChart3 className="w-5 h-5" />
          <span className="text-[11px] font-semibold mt-0.5">Laporan</span>
        </button>
      </nav>

      {/* Product Create / Edit / Delete Modal */}
      <ProductModal
        isOpen={isModalOpen}
        product={editingProduct}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveProduct}
        onDelete={handleDeleteProduct}
      />
    </div>
  );
}
