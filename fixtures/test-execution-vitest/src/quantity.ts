/** Synthetic business rule: minimum accepted quantity equals 1 (inclusive). */
export function isValidQuantity(quantity: number): boolean {
  return quantity >= 1;
}

export type OrderState = 'draft' | 'submitted' | 'cancelled';

export function canEditOrder(state: OrderState): boolean {
  return state === 'draft';
}

export function isActive(flag: boolean): boolean {
  return flag;
}
