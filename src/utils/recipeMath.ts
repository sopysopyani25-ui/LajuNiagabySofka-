import type {
  BusinessMode,
  PosCartItem,
  RecipeCostMode,
  RecipeIngredient,
  StoreProduct,
  StoreProfile,
} from '../types';

export function getEffectiveBusinessMode(profile?: StoreProfile | null): BusinessMode {
  return profile?.businessMode ?? 'hybrid';
}

export function isProductionFeatureEnabled(mode: BusinessMode): boolean {
  return mode === 'culinary_production' || mode === 'hybrid';
}

export function isRetailTypeAllowed(mode: BusinessMode): boolean {
  return mode === 'retail' || mode === 'hybrid';
}

export function getEffectiveLowStockThreshold(profile?: StoreProfile | null): number {
  const val = profile?.lowStockThreshold;
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return Math.round(val);
  }
  return 5;
}

export function roundQty(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function roundUnitCost(val: number): number {
  return Math.round(val * 100) / 100;
}

export function formatUnitCostRupiah(amount: number): string {
  const hasFraction = Math.abs(amount - Math.round(amount)) >= 0.01;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: hasFraction ? 1 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(amount);
}

export function isRawMaterial(product: StoreProduct): boolean {
  return product.itemType === 'raw_material';
}

export function isOnSaleRecipeProduct(product: StoreProduct): boolean {
  return (
    !isRawMaterial(product) &&
    Boolean(product.useRecipe) &&
    product.stockDeductionMode === 'on_sale' &&
    Boolean(product.recipeItems && product.recipeItems.length > 0)
  );
}

export interface RecipeBreakdown {
  materialCostPerBatch: number;
  materialCostPerUnit: number;
  extraCostPerUnit: number;
  extraCostPerBatch: number;
  totalCostPerBatch: number;
  unitHpp: number;
}

export function computeRecipeBreakdown(
  recipeItems: RecipeIngredient[],
  recipeYield: number,
  recipeExtraCost: number,
  recipeCostMode: RecipeCostMode,
  productMap: Map<string, StoreProduct>
): RecipeBreakdown {
  const safeYield = Math.max(1, Number(recipeYield) || 1);
  const safeExtra = Math.max(0, Number(recipeExtraCost) || 0);

  const materialCostPerBatch = recipeItems.reduce((sum, ing) => {
    const mat = productMap.get(ing.materialId);
    const matCost = mat?.costPrice ?? 0;
    return sum + Math.max(0, ing.quantity || 0) * matCost;
  }, 0);

  const materialCostPerUnit = materialCostPerBatch / safeYield;
  const extraCostPerUnit =
    recipeCostMode === 'per_batch' ? safeExtra / safeYield : safeExtra;
  const extraCostPerBatch =
    recipeCostMode === 'per_batch' ? safeExtra : safeExtra * safeYield;
  const totalCostPerBatch = materialCostPerBatch + extraCostPerBatch;
  const unitHpp = Math.round(materialCostPerUnit + extraCostPerUnit);

  return {
    materialCostPerBatch,
    materialCostPerUnit,
    extraCostPerUnit,
    extraCostPerBatch,
    totalCostPerBatch,
    unitHpp,
  };
}

export function getProductEffectiveHpp(
  product: StoreProduct,
  productMap: Map<string, StoreProduct>
): number {
  if (
    !isRawMaterial(product) &&
    product.useRecipe &&
    product.recipeItems &&
    product.recipeItems.length > 0
  ) {
    return computeRecipeBreakdown(
      product.recipeItems,
      product.recipeYield ?? 1,
      product.recipeExtraCost ?? 0,
      product.recipeCostMode ?? 'per_unit',
      productMap
    ).unitHpp;
  }
  return product.costPrice ?? 0;
}

/**
 * Computes how many total units of a product can currently be sold,
 * taking into account current cart reservations for shared raw materials.
 */
export function getAvailablePortionsInCart(
  product: StoreProduct,
  cart: PosCartItem[],
  productMap: Map<string, StoreProduct>
): number {
  if (isRawMaterial(product)) return 0;
  if (!isOnSaleRecipeProduct(product)) {
    return Math.max(0, Math.floor(product.stock));
  }

  const recipeItems = product.recipeItems ?? [];
  const yieldVal = Math.max(1, product.recipeYield ?? 1);

  // Calculate raw material already reserved by OTHER items in cart (or same item)
  const reservedByOtherCartItems = new Map<string, number>();
  for (const cartItem of cart) {
    if (cartItem.productId === product.id) continue;
    const p = productMap.get(cartItem.productId);
    if (!p || !isOnSaleRecipeProduct(p)) continue;
    const pYield = Math.max(1, p.recipeYield ?? 1);
    for (const ing of p.recipeItems ?? []) {
      const used = (ing.quantity / pYield) * cartItem.quantity;
      reservedByOtherCartItems.set(
        ing.materialId,
        (reservedByOtherCartItems.get(ing.materialId) ?? 0) + used
      );
    }
  }

  let maxUnits = Infinity;
  for (const ing of recipeItems) {
    const qtyPerUnit = ing.quantity / yieldVal;
    if (qtyPerUnit <= 0) continue;
    const mat = productMap.get(ing.materialId);
    if (!mat) return 0;
    const remainingMat = Math.max(
      0,
      mat.stock - (reservedByOtherCartItems.get(ing.materialId) ?? 0)
    );
    const possible = Math.floor(remainingMat / qtyPerUnit);
    if (possible < maxUnits) maxUnits = possible;
  }

  return Number.isFinite(maxUnits) ? Math.max(0, maxUnits) : 0;
}
