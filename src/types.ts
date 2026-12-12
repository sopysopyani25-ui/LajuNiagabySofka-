export interface StoreProfile {
  userId: string;
  storeName: string;
  ownerEmail: string;
  businessCategory?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreProduct {
  id: string;
  userId: string;
  name: string;
  sku?: string;
  category: string;
  price: number;
  costPrice?: number;
  stock: number;
  unit: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PosCartItem {
  productId: string;
  name: string;
  price: number;
  costPrice: number;
  unit: string;
  quantity: number;
  maxStock: number;
}

export type PosPaymentMethod = 'tunai' | 'qris' | 'transfer';

export interface PosTransactionItem {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  unitCost?: number;
  subtotal: number;
  cogsSubtotal?: number;
}

export interface PosTransaction {
  id: string;
  userId: string;
  receiptNumber: string;
  items: PosTransactionItem[];
  totalAmount: number;
  totalCogs?: number;
  grossProfit?: number;
  cashPaid: number;
  changeAmount: number;
  paymentMethod: PosPaymentMethod;
  createdAt?: unknown;
}

export type PurchasePaymentMethod = 'tunai' | 'transfer' | 'tempo';
export type PurchasePaymentStatus = 'lunas' | 'belum_lunas';

export interface PurchaseLineItem {
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  subtotal: number;
  previousStock: number;
  previousCost: number;
  newAverageCost: number;
}

export interface StorePurchase {
  id: string;
  userId: string;
  purchaseNumber: string;
  supplierName: string;
  purchaseDate: string;
  items: PurchaseLineItem[];
  subtotal: number;
  additionalCost: number;
  totalAmount: number;
  paymentMethod: PurchasePaymentMethod;
  paymentStatus: PurchasePaymentStatus;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ExpenseCategory =
  | 'listrik_air'
  | 'sewa'
  | 'gaji'
  | 'kemasan'
  | 'transport'
  | 'promosi'
  | 'lainnya';

export interface StoreExpense {
  id: string;
  userId: string;
  title: string;
  category: ExpenseCategory;
  amount: number;
  expenseDate: string;
  paymentMethod: PosPaymentMethod;
  createdAt?: unknown;
}
