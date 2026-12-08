import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export interface Order {
  id: string;
  title: string;
}

export const orderKeys = {
  all: ['orders'] as const,
  list: () => [...orderKeys.all, 'list'] as const,
};

export async function listOrders(): Promise<Order[]> {
  const response = await fetch('/api/orders');
  return response.json() as Promise<Order[]>;
}

export async function createOrder(title: string): Promise<void> {
  await fetch('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
}

export function useOrders() {
  return useQuery({ queryKey: orderKeys.list(), queryFn: listOrders });
}

export function useCreateOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createOrder,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}

export function OrdersPage() {
  void useOrders();
  void useCreateOrder();
  return null;
}
