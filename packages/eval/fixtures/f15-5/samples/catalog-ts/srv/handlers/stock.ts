export async function onRestock(req: any) {
  const { product, amount } = req.data;
  return { product, amount };
}
