/**
 * Security Rule Verification Scenarios (Dirty Dozen Adversarial Suite)
 * Matches security_spec.md invariants for LajuNiagabySofka.
 */
export const dirtyDozenRuleCases = [
  { id: 1, target: '/productions', op: 'list', actor: 'unauthenticated', expected: 'PERMISSION_DENIED' },
  { id: 2, target: '/productions/prdlog-b', op: 'get', actor: 'userA', expected: 'PERMISSION_DENIED' },
  { id: 3, target: '/productions', op: 'list', actor: 'userA-without-userId-filter', expected: 'PERMISSION_DENIED' },
  { id: 4, target: '/productions/prdlog-1', op: 'create', actor: 'userA', payload: { userId: 'userB' }, expected: 'PERMISSION_DENIED' },
  { id: 5, target: '/purchases/pur-1', op: 'create', actor: 'userA', payload: { totalAmount: 1, subtotal: 50000, additionalCost: 0 }, expected: 'PERMISSION_DENIED' },
  { id: 6, target: '/productions/prdlog-1', op: 'create', actor: 'userA', payload: { overrideHpp: true }, expected: 'PERMISSION_DENIED' },
  { id: 7, target: '/products/prod-1', op: 'create', actor: 'userA', payload: { itemType: 'admin_item', costPrice: -500 }, expected: 'PERMISSION_DENIED' },
  { id: 8, target: '/productions/prdlog-1', op: 'create', actor: 'userA', payload: { quantityProduced: 0 }, expected: 'PERMISSION_DENIED' },
  { id: 9, target: '/productions/prdlog-1', op: 'create', actor: 'userA', payload: { createdAt: 'client-time' }, expected: 'PERMISSION_DENIED' },
  { id: 10, target: '/productions/prdlog-a', op: 'update', actor: 'userA', payload: { quantityProduced: 999 }, expected: 'PERMISSION_DENIED' },
  { id: 11, target: '/expenses/exp-b', op: 'delete', actor: 'userA', expected: 'PERMISSION_DENIED' },
  { id: 12, target: '/productions/' + 'a'.repeat(200), op: 'create', actor: 'userA', expected: 'PERMISSION_DENIED' },
];
