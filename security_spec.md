# Security Specification — LajuNiagabySofka (UMKM Kasir, Pembelian, HPP & Laporan Keuangan)

## 1. Data Invariants
1. Strict tenant isolation: Every document in `profiles/{userId}`, `products/{productId}`, `transactions/{transactionId}`, `purchases/{purchaseId}`, and `expenses/{expenseId}` is strictly bound to `request.auth.uid`. User A can never read, list, create, update, or delete User B's data.
2. `purchases/{purchaseId}` enforces `totalAmount == subtotal + additionalCost`, bounded `items` (`1..30`), non-negative numeric prices/quantities, and valid `paymentMethod`/`paymentStatus` enums.
3. Only `paymentStatus` (settling `belum_lunas` -> `lunas`) and `updatedAt` may be updated on an existing `purchases` document by its owner; purchase items and totals remain immutable after stock/HPP update.
4. `transactions/{transactionId}` validates optional `totalCogs >= 0` and `grossProfit == totalAmount - totalCogs`.
5. `expenses/{expenseId}` enforces strictly positive/non-negative `amount`, allowed category enum, and immutable `userId`/`createdAt`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read or list on `/purchases` or `/expenses` -> `PERMISSION_DENIED`
2. User A attempting `get` on User B's `/purchases/pur-b` -> `PERMISSION_DENIED`
3. User A running blanket `list` on `/purchases` without `where('userId', '==', uidA)` -> `PERMISSION_DENIED`
4. User A creating a purchase with `userId: uidB` -> `PERMISSION_DENIED`
5. Client manipulating `totalAmount != subtotal + additionalCost` on `/purchases` -> `PERMISSION_DENIED`
6. Client injecting shadow field `isPaidOverride: true` on `/purchases` or `/expenses` -> `PERMISSION_DENIED`
7. Client setting negative `costPrice` on `/products` -> `PERMISSION_DENIED`
8. Client setting negative `amount` on `/expenses` -> `PERMISSION_DENIED`
9. Client forging `createdAt` != `request.time` on `/purchases` or `/expenses` -> `PERMISSION_DENIED`
10. Client mutating `totalAmount` or `items` on an existing `/purchases` document -> `PERMISSION_DENIED`
11. User A deleting User B's `/expenses/exp-b` -> `PERMISSION_DENIED`
12. Oversized 1.5KB string in `/purchases/{purchaseId}` document ID -> `PERMISSION_DENIED`
