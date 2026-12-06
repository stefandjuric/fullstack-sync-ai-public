import { clampQuantity, isNonEmpty } from '../../shared/validationHelper';

type Props = {
  sku: string;
  quantity: number;
  canOrder: boolean;
  loading: boolean;
};

export function OrdersPage({ sku, quantity, canOrder, loading }: Props) {
  const disabled = !canOrder || !isNonEmpty(sku) || loading;

  async function handleCreateOrder() {
    if (!canOrder) return;
    if (!isNonEmpty(sku)) return;
    const qty = clampQuantity(quantity);
    await fetch('/api/billing/orders', {
      method: 'POST',
      body: JSON.stringify({ sku, quantity: qty }),
    });
  }

  return (
    <form>
      <button type="button" disabled={disabled} onClick={handleCreateOrder}>
        Place order
      </button>
    </form>
  );
}
