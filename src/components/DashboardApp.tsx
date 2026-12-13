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
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Calculator,
  CheckCircle2,
  Edit3,
  Factory,
  LayoutDashboard,
  LogOut,
  Minus,
  Package,
  PackagePlus,
  Plus,
  Receipt,
  Search,
  Settings,
  Settings2,
  ShoppingCart,
  Store,
  Wallet,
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
  BusinessMode,
  PosCartItem,
  PosTransaction,
  ProductItemType,
  StoreExpense,
  StoreProduct,
  StoreProduction,
  StoreProfile,
  StorePurchase,
} from '../types';
import { ProductModal, type ProductSavePayload } from './ProductModal';
import { ProductionModal } from './ProductionModal';
import {
  StoreSettingsView,
  type StoreProfileUpdatePayload,
} from './StoreSettingsView';
import { getBusinessModeLabel } from './BusinessModeSelector';
import { PosCashierView } from './PosCashierView';
import { ReceiptModal } from './ReceiptModal';
import { PurchasesView } from './PurchasesView';
import { FinancialReportsView } from './FinancialReportsView';
import { SalesTrendChart } from './SalesTrendChart';
import {
  formatUnitCostRupiah,
  getAvailablePortionsInCart,
  getEffectiveBusinessMode,
  getEffectiveLowStockThreshold,
  getProductEffectiveHpp,
  isOnSaleRecipeProduct,
  isProductionFeatureEnabled,
  isRawMaterial,
  roundQty,
} from '../utils/recipeMath';

interface DashboardAppProps {
  user: User;
  profile: StoreProfile;
  isOffline: boolean;
}

type ActiveTab =
  | 'dashboard'
  | 'kasir'
  | 'produk'
  | 'pembelian'
  | 'laporan'
  | 'pengaturan';

export function DashboardApp({ user, profile, isOffline }: DashboardAppProps) {
  const businessMode = getEffectiveBusinessMode(profile);
  const productionEnabled = isProductionFeatureEnabled(businessMode);
  const lowStockThreshold = getEffectiveLowStockThreshold(profile);

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [transactions, setTransactions] = useState<PosTransaction[]>([]);
  const [purchases, setPurchases] = useState<StorePurchase[]>([]);
  const [expenses, setExpenses] = useState<StoreExpense[]>([]);
  const [productions, setProductions] = useState<StoreProduction[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [productionBanner, setProductionBanner] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low'>('all');
  const [itemTypeFilter, setItemTypeFilter] = useState<
    'all' | 'finished_product' | 'raw_material'
  >('all');

  // Product Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<StoreProduct | null>(null);
  const [modalDefaultItemType, setModalDefaultItemType] =
    useState<ProductItemType>('finished_product');

  // Production Modal state
  const [isProductionModalOpen, setIsProductionModalOpen] = useState(false);
  const [productionTargetProduct, setProductionTargetProduct] =
    useState<StoreProduct | null>(null);

  // POS Cart state
  const [posCart, setPosCart] = useState<PosCartItem[]>([]);
  const [viewingReceipt, setViewingReceipt] = useState<PosTransaction | null>(null);

  useEffect(() => {
    if (!productionEnabled && itemTypeFilter === 'raw_material') {
      setItemTypeFilter('all');
    }
  }, [productionEnabled, itemTypeFilter]);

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

    const productionsQuery = query(
      collection(db, 'productions'),
      where('userId', '==', user.uid),
      limit(100)
    );

    const unsubProductions = onSnapshot(
      productionsQuery,
      (snapshot) => {
        const list: StoreProduction[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StoreProduction, 'id'>),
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
        setProductions(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'productions');
      }
    );

    return () => {
      unsubProducts();
      unsubTx();
      unsubPurchases();
      unsubExpenses();
      unsubProductions();
    };
  }, [user.uid]);

  const productMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const metrics = useMemo(() => {
    const finishedProducts = products.filter((p) => !isRawMaterial(p));
    const rawMaterials = productionEnabled
      ? products.filter((p) => isRawMaterial(p))
      : [];
    const visibleItems = productionEnabled ? products : finishedProducts;
    const totalProducts = visibleItems.length;

    const inventoryCostValue = visibleItems.reduce(
      (sum, p) => sum + Math.round(p.stock * (p.costPrice ?? 0)),
      0
    );

    const getEffectiveAvailable = (p: StoreProduct): number =>
      isOnSaleRecipeProduct(p)
        ? getAvailablePortionsInCart(p, [], productMap)
        : p.stock;

    const lowStockProducts = visibleItems.filter(
      (p) => getEffectiveAvailable(p) <= lowStockThreshold
    );
    const lowStockCount = lowStockProducts.length;
    const totalSales = transactions.reduce((sum, tx) => sum + tx.totalAmount, 0);

    const totalGrossProfit = transactions.reduce((sum, tx) => {
      if (typeof tx.grossProfit === 'number') return sum + tx.grossProfit;
      const cogs =
        typeof tx.totalCogs === 'number'
          ? tx.totalCogs
          : tx.items.reduce(
              (s, item) =>
                s +
                (item.cogsSubtotal ??
                  (item.unitCost ?? productMap.get(item.productId)?.costPrice ?? 0) *
                    item.quantity),
              0
            );
      return sum + (tx.totalAmount - cogs);
    }, 0);

    return {
      totalProducts,
      finishedCount: finishedProducts.length,
      rawMaterialCount: rawMaterials.length,
      inventoryCostValue,
      lowStockProducts,
      lowStockCount,
      totalSales,
      totalGrossProfit,
    };
  }, [products, transactions, productMap, productionEnabled, lowStockThreshold]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      if (!productionEnabled && isRawMaterial(p)) return false;
      if (itemTypeFilter === 'finished_product' && isRawMaterial(p)) return false;
      if (itemTypeFilter === 'raw_material' && !isRawMaterial(p)) return false;
      if (stockFilter === 'low') {
        const avail = isOnSaleRecipeProduct(p)
          ? getAvailablePortionsInCart(p, [], productMap)
          : p.stock;
        if (avail > lowStockThreshold) return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    });
  }, [
    products,
    productionEnabled,
    itemTypeFilter,
    stockFilter,
    searchTerm,
    productMap,
    lowStockThreshold,
  ]);

  const posCartCount = posCart.reduce((s, item) => s + item.quantity, 0);

  const handleSaveProduct = async (payload: ProductSavePayload) => {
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
          itemType: payload.itemType,
          useRecipe: payload.useRecipe,
          recipeYield: payload.recipeYield,
          recipeCostMode: payload.recipeCostMode,
          recipeExtraCost: payload.recipeExtraCost,
          recipeItems: payload.recipeItems,
          stockDeductionMode: payload.stockDeductionMode,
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
          itemType: payload.itemType,
          useRecipe: payload.useRecipe,
          recipeYield: payload.recipeYield,
          recipeCostMode: payload.recipeCostMode,
          recipeExtraCost: payload.recipeExtraCost,
          recipeItems: payload.recipeItems,
          stockDeductionMode: payload.stockDeductionMode,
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
    if (isOnSaleRecipeProduct(product)) return;
    const nextStock = roundQty(product.stock + delta);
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
    if (isRawMaterial(product)) return;
    const availableStock = getAvailablePortionsInCart(product, posCart, productMap);
    const effectiveCost = getProductEffectiveHpp(product, productMap);
    if (availableStock <= 0) return;

    setPosCart((prev) => {
      const existing = prev.find((c) => c.productId === product.id);
      if (existing) {
        if (existing.quantity >= availableStock) return prev;
        return prev.map((c) =>
          c.productId === product.id
            ? {
                ...c,
                quantity: c.quantity + 1,
                maxStock: availableStock,
                costPrice: effectiveCost,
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
          costPrice: effectiveCost,
          unit: product.unit,
          quantity: 1,
          maxStock: availableStock,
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

  const handleSaveStoreSettings = async (payload: StoreProfileUpdatePayload) => {
    try {
      await updateDoc(doc(db, 'profiles', user.uid), {
        storeName: payload.storeName,
        businessMode: payload.businessMode,
        storeAddress: payload.storeAddress,
        storePhone: payload.storePhone,
        receiptFooter: payload.receiptFooter,
        lowStockThreshold: payload.lowStockThreshold,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      throw new Error(mapDatabaseErrorMessage(err));
    }
  };

  const handleUpdateStoreProfile = async (
    newStoreName: string,
    newBusinessMode: BusinessMode
  ) => {
    try {
      await updateDoc(doc(db, 'profiles', user.uid), {
        storeName: newStoreName,
        businessMode: newBusinessMode,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      throw new Error(mapDatabaseErrorMessage(err));
    }
  };

  return (
    <div
      className={`min-h-screen bg-[#F8FAFC] lg:pb-12 ${
        activeTab === 'kasir' && posCartCount > 0 ? 'pb-40' : 'pb-24'
      }`}
    >
      {/* Compact Sticky Top Header (h-14 = 56px, respects 15% mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200/80 print:hidden">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
          {/* Zone 1: Store Name */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <span className="font-display text-lg font-semibold text-slate-900 truncate">
              {profile.storeName}
            </span>
          </div>

          {/* Zone 2: Desktop Navigation (lg+ viewports; tablets & phones use Bottom Nav) */}
          <nav
            aria-label="Navigasi dashboard"
            className="hidden lg:flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                { id: 'dashboard', label: 'Dashboard' },
                { id: 'kasir', label: posCartCount > 0 ? `Kasir (${posCartCount})` : 'Kasir' },
                { id: 'produk', label: `Produk (${metrics.totalProducts})` },
                { id: 'pembelian', label: 'Pembelian' },
                { id: 'laporan', label: 'Laporan' },
              ] as { id: ActiveTab; label: string }[]
            ).map((navItem) => (
              <button
                key={navItem.id}
                type="button"
                onClick={() => setActiveTab(navItem.id)}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                  activeTab === navItem.id
                    ? 'text-[#0F766E] border-[#0F766E] font-semibold'
                    : 'text-slate-600 border-transparent hover:text-slate-900'
                }`}
              >
                {navItem.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Store Settings & Logout Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('pengaturan')}
              aria-label="Pengaturan Toko"
              className={`min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'pengaturan'
                  ? 'bg-teal-50 text-[#0F766E] border-[#0F766E]/40'
                  : 'text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Pengaturan</span>
            </button>
            <button
              type="button"
              onClick={() => logoutUser()}
              className="min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main
        className={`mx-auto px-4 sm:px-6 pt-5 sm:pt-7 space-y-6 ${
          activeTab === 'kasir' ? 'max-w-7xl' : 'max-w-6xl'
        }`}
      >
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

        {/* TAB 0: DASHBOARD UTAMA */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Hero Greeting + Quick Actions */}
            <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
                  Ringkasan {profile.storeName}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  Pantau stok, transaksi kasir, dan kesehatan keuangan usaha Anda.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('pengaturan')}
                  className="min-h-[44px] px-3.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl shadow-xs transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Settings2 className="w-4 h-4 text-[#0F766E]" />
                  <span>Mode: {getBusinessModeLabel(businessMode)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingProduct(null);
                    setModalDefaultItemType('finished_product');
                    setIsModalOpen(true);
                  }}
                  className="min-h-[44px] px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold rounded-xl shadow-sm transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Package className="w-4 h-4 text-[#0F766E]" />
                  <span>Tambah Produk</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('kasir')}
                  className="min-h-[44px] px-4 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs sm:text-sm font-semibold rounded-xl shadow-sm transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Mulai Transaksi Kasir</span>
                </button>
              </div>
            </section>

            {/* 4 Icon-Circled Stat Cards */}
            <section
              aria-label="Ringkasan statistik toko"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4"
            >
              <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
                  <Package className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">
                    {productionEnabled ? 'Total Produk & Bahan' : 'Total Produk'}
                  </p>
                  <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-0.5">
                    {metrics.totalProducts}
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums truncate mt-0.5">
                    {productionEnabled
                      ? `${metrics.finishedCount} Jual · ${metrics.rawMaterialCount} Bahan · Aset ${formatRupiah(metrics.inventoryCostValue)}`
                      : `Aset HPP ${formatRupiah(metrics.inventoryCostValue)}`}
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Stok Menipis</p>
                  <p
                    className={`font-display text-2xl sm:text-3xl font-bold tabular-nums mt-0.5 ${
                      metrics.lowStockCount > 0 ? 'text-amber-600' : 'text-slate-900'
                    }`}
                  >
                    {metrics.lowStockCount}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Produk stok &le; {lowStockThreshold} unit
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Transaksi</p>
                  <p className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-0.5">
                    {transactions.length}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {purchases.length} kulakan tercatat
                  </p>
                </div>
              </div>

              <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-4 sm:p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <Wallet className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Total Omzet</p>
                  <p className="font-display text-xl sm:text-2xl font-bold text-[#0F766E] tabular-nums mt-0.5 truncate">
                    {formatRupiah(metrics.totalSales)}
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums truncate mt-0.5">
                    Laba kotor {formatRupiah(metrics.totalGrossProfit)}
                  </p>
                </div>
              </div>
            </section>

            {/* Chart + Recent Transactions Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7">
                <SalesTrendChart
                  transactions={transactions}
                  products={products}
                  onStartTransaction={() => setActiveTab('kasir')}
                  compact
                />
              </div>

              <section className="lg:col-span-5 bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                    Transaksi Terbaru
                  </h2>
                  {transactions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('laporan')}
                      className="text-xs font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1"
                    >
                      <span>Lihat Laporan</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {transactions.length === 0 ? (
                  <div className="py-8 px-4 rounded-xl bg-slate-50/80 border border-dashed border-slate-200 text-center space-y-3">
                    <div className="w-14 h-14 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center mx-auto">
                      <Receipt className="w-7 h-7" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-900">
                        Belum ada transaksi kasir
                      </p>
                      <p className="text-xs text-slate-500">
                        Catat penjualan pertama Anda di kasir agar stok &amp; laporan terhitung otomatis.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('kasir')}
                      className="min-h-[44px] px-5 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Mulai Transaksi Kasir</span>
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {transactions.slice(0, 5).map((tx) => (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => setViewingReceipt(tx)}
                        className="w-full text-left py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 hover:bg-slate-50/80 rounded-lg px-1.5 -mx-1.5 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-semibold text-slate-900">
                            #{tx.receiptNumber} · {tx.paymentMethod.toUpperCase()}
                          </p>
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            {tx.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                          </p>
                        </div>
                        <span className="text-sm font-bold text-[#0F766E] tabular-nums shrink-0">
                          {formatRupiah(tx.totalAmount)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Low Stock Alert Strip */}
            {metrics.lowStockCount > 0 && (
              <section className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Perlu Restok Segera ({metrics.lowStockCount} Produk)
                      </h2>
                      <p className="text-xs text-slate-500">
                        Stok tersisa {lowStockThreshold} unit atau kurang. Tambah stok lewat Pembelian / Kulakan.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('pembelian')}
                    className="min-h-[38px] px-3.5 text-xs font-semibold text-[#0F766E] bg-teal-50 hover:bg-teal-100 rounded-xl whitespace-nowrap shrink-0"
                  >
                    Catat Kulakan
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {metrics.lowStockProducts.slice(0, 6).map((p) => {
                    const isOnSale = isOnSaleRecipeProduct(p);
                    const effectiveStock = isOnSale
                      ? getAvailablePortionsInCart(p, [], productMap)
                      : p.stock;
                    return (
                      <div
                        key={p.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {p.name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {p.category}
                            {isRawMaterial(p) ? ' · Bahan Baku' : ''}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-bold tabular-nums shrink-0 ${
                            effectiveStock <= 0 ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {effectiveStock <= 0
                            ? 'Habis'
                            : `${effectiveStock} ${p.unit}`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 1: PRODUK, BAHAN BAKU & RESEP */}
        {activeTab === 'produk' && (
          <section className="space-y-5">
            {productionBanner && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F766E]" />
                  <span>{productionBanner}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setProductionBanner(null)}
                  className="font-semibold underline shrink-0"
                >
                  Tutup
                </button>
              </div>
            )}

            {/* Category Tabs + Search + Stock Filter + Actions */}
            <div className="flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {/* Item Type Filter: All / Produk Siap Jual / Bahan Baku (only when Production mode enabled) */}
                {productionEnabled ? (
                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-auto overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setItemTypeFilter('all')}
                      className={`min-h-[38px] px-3.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                        itemTypeFilter === 'all'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Semua ({metrics.totalProducts})
                    </button>
                    <button
                      type="button"
                      onClick={() => setItemTypeFilter('finished_product')}
                      className={`min-h-[38px] px-3.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                        itemTypeFilter === 'finished_product'
                          ? 'bg-white text-[#0F766E] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Produk Siap Jual ({metrics.finishedCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setItemTypeFilter('raw_material')}
                      className={`min-h-[38px] px-3.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                        itemTypeFilter === 'raw_material'
                          ? 'bg-white text-[#0F766E] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Bahan Baku ({metrics.rawMaterialCount})
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>Mode Retail · Produk Beli &amp; Jual Langsung</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('pengaturan')}
                      className="font-semibold text-[#0F766E] hover:underline whitespace-nowrap"
                    >
                      Ubah Mode
                    </button>
                  </div>
                )}

                {/* Production & Add CTA */}
                <div className="flex items-center gap-2 shrink-0">
                  {productionEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setProductionTargetProduct(null);
                        setIsProductionModalOpen(true);
                      }}
                      className="min-h-[44px] px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl shadow-xs transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      <Factory className="w-4 h-4 text-[#0F766E]" />
                      <span>Catat Produksi</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(null);
                      setModalDefaultItemType(
                        productionEnabled && itemTypeFilter === 'raw_material'
                          ? 'raw_material'
                          : 'finished_product'
                      );
                      setIsModalOpen(true);
                    }}
                    className="min-h-[44px] px-4 sm:px-5 bg-[#0F766E] text-white text-xs sm:text-sm font-semibold rounded-xl hover:bg-[#115E59] shadow-sm transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>
                      {productionEnabled && itemTypeFilter === 'raw_material'
                        ? 'Tambah Bahan Baku'
                        : 'Tambah Produk'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-1 items-center gap-2.5">
                <div className="relative flex-1 sm:max-w-xs">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={
                      productionEnabled
                        ? 'Cari nama produk, bahan, atau SKU...'
                        : 'Cari nama produk atau SKU...'
                    }
                    className="w-full min-h-[42px] pl-10 pr-3.5 text-sm bg-white border border-slate-200/80 shadow-xs rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0F766E]"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => setStockFilter('all')}
                    className={`min-h-[34px] px-3 text-xs font-semibold rounded-lg transition-colors ${
                      stockFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Semua Stok
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockFilter('low')}
                    className={`min-h-[34px] px-3 text-xs font-semibold rounded-lg transition-colors ${
                      stockFilter === 'low'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Menipis ({metrics.lowStockCount})
                  </button>
                </div>
              </div>
            </div>

            {loadingProducts ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-44 bg-white border border-slate-200/80 shadow-sm rounded-xl animate-pulse"
                  />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-10 text-center space-y-3">
                <div className="w-14 h-14 rounded-full bg-teal-50 text-[#0F766E] flex items-center justify-center mx-auto">
                  <Package className="w-7 h-7" />
                </div>
                <h2 className="font-display text-xl font-semibold text-slate-900">
                  {metrics.totalProducts === 0
                    ? `Belum ada produk di ${profile.storeName}`
                    : 'Item tidak ditemukan'}
                </h2>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  {metrics.totalProducts === 0
                    ? productionEnabled
                      ? 'Tambahkan Bahan Baku (tepung, gula, kopi, kemasan) atau Produk Siap Jual dengan tipe Barang Jadi, Racikan Dadakan, atau Produksi Batch.'
                      : 'Tambahkan produk pertama Anda untuk mulai mencatat stok dan melayani transaksi kasir.'
                    : 'Coba ubah filter kategori, status stok, atau kata kunci pencarian.'}
                </p>
                {metrics.totalProducts === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProduct(null);
                      setModalDefaultItemType(
                        productionEnabled && itemTypeFilter === 'raw_material'
                          ? 'raw_material'
                          : 'finished_product'
                      );
                      setIsModalOpen(true);
                    }}
                    className="min-h-[46px] px-5 bg-[#0F766E] text-white text-sm font-semibold rounded-xl hover:bg-[#115E59] inline-flex items-center gap-2 shadow-sm"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah Produk Pertama</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredProducts.map((product) => {
                  const raw = isRawMaterial(product);
                  const onSale = isOnSaleRecipeProduct(product);
                  const isBatchRecipe =
                    !raw &&
                    Boolean(product.useRecipe) &&
                    product.stockDeductionMode !== 'on_sale';
                  const effectiveStock = onSale
                    ? getAvailablePortionsInCart(product, [], productMap)
                    : product.stock;
                  const effectiveHpp = getProductEffectiveHpp(product, productMap);
                  const isLow = effectiveStock > 0 && effectiveStock <= lowStockThreshold;
                  const isOut = effectiveStock <= 0;

                  return (
                    <article
                      key={product.id}
                      className="bg-white border border-slate-200/80 shadow-sm rounded-xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                          <span className="truncate">
                            {raw
                              ? `Bahan Baku · ${product.category}`
                              : product.useRecipe
                              ? onSale
                                ? `Resep Pesan-Buat · ${product.category}`
                                : `Resep Batch · ${product.category}`
                              : product.category}
                            {product.sku ? ` · ${product.sku}` : ''}
                          </span>
                          <span
                            className={`font-semibold whitespace-nowrap ${
                              isOut
                                ? 'text-red-700'
                                : isLow
                                ? 'text-amber-600'
                                : 'text-[#0F766E]'
                            }`}
                          >
                            {onSale
                              ? isOut
                                ? 'Bahan Habis'
                                : `Bisa buat ${effectiveStock} ${product.unit}`
                              : isOut
                              ? 'Stok Habis'
                              : isLow
                              ? `Menipis (${product.stock})`
                              : `Stok ${product.stock} ${product.unit}`}
                          </span>
                        </div>

                        <h3 className="text-base font-semibold text-slate-900 leading-snug mb-1">
                          {product.name}
                        </h3>

                        {raw ? (
                          <>
                            <p className="text-lg font-bold text-slate-900 tabular-nums">
                              {formatUnitCostRupiah(product.costPrice ?? 0)}
                              <span className="text-xs font-normal text-slate-500 ml-1">
                                / {product.unit}
                              </span>
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                              Nilai Stok:{' '}
                              {formatRupiah(
                                Math.round(product.stock * (product.costPrice ?? 0))
                              )}
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="text-lg font-bold text-slate-900 tabular-nums">
                              {formatRupiah(product.price)}
                              <span className="text-xs font-normal text-slate-500 ml-1">
                                / {product.unit}
                              </span>
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                              {product.useRecipe ? 'HPP Resep: ' : 'Modal (HPP): '}
                              {formatRupiah(effectiveHpp)} · Laba{' '}
                              <span className="font-semibold text-[#0F766E]">
                                {formatRupiah(product.price - effectiveHpp)}
                              </span>
                            </p>
                          </>
                        )}
                      </div>

                      <div className="pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        {/* Quick Stock Steppers or Auto indicator */}
                        {onSale ? (
                          <span className="text-[11px] font-medium text-slate-500">
                            Potong bahan saat jual
                          </span>
                        ) : (
                          <div className="inline-flex items-center border border-slate-200 rounded-xl">
                            <button
                              type="button"
                              disabled={product.stock <= 0}
                              onClick={() => handleQuickAdjustStock(product, -1)}
                              aria-label={`Kurangi stok ${product.name}`}
                              className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="min-w-[36px] px-1 text-center text-xs font-semibold tabular-nums">
                              {product.stock}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleQuickAdjustStock(product, 1)}
                              aria-label={`Tambah stok ${product.name}`}
                              className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-50"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(product);
                              setModalDefaultItemType(
                                product.itemType ?? 'finished_product'
                              );
                              setIsModalOpen(true);
                            }}
                            aria-label={`Edit ${product.name}`}
                            className="min-h-[40px] px-2.5 inline-flex items-center gap-1 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Ubah</span>
                          </button>

                          {raw ? (
                            <button
                              type="button"
                              onClick={() => setActiveTab('pembelian')}
                              className="min-h-[40px] px-3 text-xs font-semibold bg-teal-50 text-[#0F766E] rounded-xl hover:bg-teal-100 transition-colors whitespace-nowrap"
                            >
                              Kulakan
                            </button>
                          ) : (
                            <>
                              {productionEnabled && isBatchRecipe && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProductionTargetProduct(product);
                                    setIsProductionModalOpen(true);
                                  }}
                                  className="min-h-[40px] px-2.5 text-xs font-semibold bg-teal-50 text-[#0F766E] rounded-xl hover:bg-teal-100 transition-colors whitespace-nowrap inline-flex items-center gap-1"
                                >
                                  <Factory className="w-3.5 h-3.5" />
                                  <span>Produksi</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isOut}
                                onClick={() => {
                                  handleAddToPosCart(product);
                                  setActiveTab('kasir');
                                }}
                                className="min-h-[40px] px-3 text-xs font-semibold bg-[#0F766E] text-white rounded-xl hover:bg-[#115E59] disabled:bg-slate-200 disabled:text-slate-500 transition-colors whitespace-nowrap"
                              >
                                + Kasir
                              </button>
                            </>
                          )}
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
            storeProfile={profile}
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
            businessMode={businessMode}
            products={products}
            purchases={purchases}
            expenses={expenses}
          />
        )}

        {/* TAB 4: LAPORAN KEUANGAN LENGKAP & ANALITIK */}
        {activeTab === 'laporan' && (
          <FinancialReportsView
            profile={profile}
            products={products}
            transactions={transactions}
            purchases={purchases}
            expenses={expenses}
            productions={productions}
            onUpdateStoreProfile={handleUpdateStoreProfile}
            onGoToCashier={() => setActiveTab('kasir')}
          />
        )}

        {/* TAB 5: PENGATURAN TOKO (STORE SETTINGS) */}
        {activeTab === 'pengaturan' && (
          <StoreSettingsView
            profile={profile}
            onSave={handleSaveStoreSettings}
            onBack={() => setActiveTab('dashboard')}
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

      {/* Fixed Bottom Navigation Bar for Mobile & Small Tablets (< 1024px) */}
      <nav
        aria-label="Navigasi bawah seluler"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200/80 shadow-[0_-2px_10px_rgba(15,23,42,0.04)] grid grid-cols-5 print:hidden"
      >
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'dashboard' ? 'text-[#0F766E]' : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">
            Dashboard
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('kasir')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'kasir' ? 'text-[#0F766E]' : 'text-slate-500'
          }`}
        >
          <Calculator className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">
            Kasir {posCartCount > 0 ? `(${posCartCount})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('produk')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'produk' ? 'text-[#0F766E]' : 'text-slate-500'
          }`}
        >
          <Package className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">
            Produk
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('pembelian')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'pembelian' ? 'text-[#0F766E]' : 'text-slate-500'
          }`}
        >
          <PackagePlus className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">
            Kulakan
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('laporan')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeTab === 'laporan' ? 'text-[#0F766E]' : 'text-slate-500'
          }`}
        >
          <BarChart3 className="w-5 h-5" />
          <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">
            Laporan
          </span>
        </button>
      </nav>

      {/* Product Create / Edit / Delete Modal */}
      <ProductModal
        isOpen={isModalOpen}
        product={editingProduct}
        allProducts={products}
        businessMode={businessMode}
        defaultItemType={modalDefaultItemType}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveProduct}
        onDelete={handleDeleteProduct}
      />

      {/* Batch Production Modal */}
      <ProductionModal
        isOpen={isProductionModalOpen}
        userId={user.uid}
        initialProduct={productionTargetProduct}
        allProducts={products}
        onClose={() => setIsProductionModalOpen(false)}
        onSuccess={(msg) => setProductionBanner(msg)}
      />

      {/* Receipt Reprint / Share Modal from Recent Transactions */}
      <ReceiptModal
        receipt={viewingReceipt}
        storeProfile={profile}
        onNewTransaction={() => setViewingReceipt(null)}
      />
    </div>
  );
}
