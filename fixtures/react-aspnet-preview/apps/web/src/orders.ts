import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export function useOrder(id: string) {
  return useQuery({
    queryKey: ['orders', id],
    queryFn: async () => {
      const res = await fetch(`/api/orders/${id}`);
      return res.json();
    },
  });
}

export function useCreateOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { customerId: string; quantity: number; sku: string }) => {
      const res = await fetch('/api/orders', { method: 'POST', body: JSON.stringify(body) });
      return res.json();
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });
}
