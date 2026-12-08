# React + NestJS + TanStack Query Full-Stack Example

This synthetic monorepo example demonstrates FullStack Sync AI's cross-layer framework intelligence (`F8`):

- `apps/api/` — NestJS backend (`OrdersController`, `OrdersService`, `CreateOrderDto`, `OrderResponseDto`, `OrdersModule`)
- `apps/web/` — React + TypeScript + TanStack Query frontend (`orderKeys`, `useOrders`, `useCreateOrder`, `OrdersPage`)
- `openapi.json` — Local OpenAPI 3.0.3 contract
- `fssync.config.json` — Configuration enabling both OpenAPI validation and static NestJS cross-layer analysis

## Try It

```bash
npx fullstack-sync-ai doctor --project examples/react-nestjs-tanstack
npx fullstack-sync-ai scan --project examples/react-nestjs-tanstack
npx fullstack-sync-ai impact --project examples/react-nestjs-tanstack --node "dto:nestjs:apps/api/src/orders.dto.ts:CreateOrderDto" --relation semantic --depth 10
```
