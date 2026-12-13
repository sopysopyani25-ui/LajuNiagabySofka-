# Security Specification — LajuNiagabySofka (UMKM Kasir, Bahan Baku, Resep HPP, Produksi & Laporan Keuangan)

## 1. Data Invariants
1. Strict tenant isolation: Every document in `profiles/{userId}`, `products/{productId}`, `transactions/{transactionId}`, `purchases/{purchaseId}`, `expenses/{expenseId}`, and `productions/{productionId}` is strictly bound to `request.auth.uid`. User A can never read, list, create, update, or delete User B's data.
2. `products/{productId}` validates `itemType` (`finished_product` | `raw_material`), `stockDeductionMode` (`batch_production` | `on_sale`), `recipeCostMode` (`per_unit` | `per_batch`), `recipeYield >= 1`, `recipeExtraCost >= 0`, and bounded `recipeItems` (`<= 30`), preventing shadow fields and negative prices/stocks.
3. `purchases/{purchaseId}` enforces `totalAmount == subtotal + additionalCost`, bounded `items` (`1..30`), non-negative numeric prices/quantities, and valid `paymentMethod`/`paymentStatus` enums.
4. Only `paymentStatus` (settling `belum_lunas` -> `lunas`) and `updatedAt` may be updated on an existing `purchases` document by its owner; purchase items and totals remain immutable after stock/HPP update.
5. `transactions/{transactionId}` validates optional `subtotalAmount >= 0`, `discountAmount >= 0`, exact `totalAmount == subtotalAmount - discountAmount` when discount fields are provided, optional `totalCogs >= 0`, and bounded `grossProfit`.
6. `productions/{productionId}` enforces strictly positive `quantityProduced > 0`, bounded `materialsUsed` (`1..30`), non-negative `totalProductionCost` and `unitHpp`, immutable after creation (`update: false, delete: false`), and server `createdAt == request.time`.
7. `expenses/{expenseId}` enforces strictly non-negative `amount`, allowed category enum, and immutable `userId`/`createdAt`.
8. `profiles/{userId}` restricts optional `businessMode` strictly to `'retail' | 'culinary_production' | 'hybrid'`, bounds optional `storeAddress`, `storePhone`, `receiptFooter`, and `lowStockThreshold` (`0..100000`), and prevents non-owner modifications or arbitrary profile shadow keys.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read or list on `/productions`, `/purchases`, or `/expenses` -> `PERMISSION_DENIED`
2. User A attempting `get` on User B's `/productions/prdlog-b` -> `PERMISSION_DENIED`
3. User A running blanket `list` on `/productions` without `where('userId', '==', uidA)` -> `PERMISSION_DENIED`
4. User A creating a production log with `userId: uidB` -> `PERMISSION_DENIED`
5. Client manipulating `totalAmount != subtotal + additionalCost` on `/purchases` -> `PERMISSION_DENIED`
6. Client injecting shadow field `overrideHpp: true` on `/products` or `/productions` -> `PERMISSION_DENIED`
7. Client setting invalid `businessMode: 'enterprise_admin'` on `/profiles/{uid}` or `itemType: 'admin_item'` on `/products` -> `PERMISSION_DENIED`
8. Client setting `quantityProduced <= 0` on `/productions` -> `PERMISSION_DENIED`
9. Client forging `createdAt` != `request.time` on `/productions` or `/purchases` -> `PERMISSION_DENIED`
10. Client mutating `materialsUsed` or `quantityProduced` on an existing `/productions` document -> `PERMISSION_DENIED`
11. User A deleting User B's `/expenses/exp-b` -> `PERMISSION_DENIED`
12. Oversized 1.5KB string in `/productions/{productionId}` document ID -> `PERMISSION_DENIED`
