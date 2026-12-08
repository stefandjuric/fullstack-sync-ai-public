export async function createOrder(body: { customerId: string; quantity: number; sku: string }) {
  return fetch('/api/orders', { method: 'POST', body: JSON.stringify(body) });
}
