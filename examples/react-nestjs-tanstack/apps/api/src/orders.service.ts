import type { CreateOrderDto, OrderResponseDto } from './orders.dto';

@Injectable()
export class OrdersService {
  list(): Promise<OrderResponseDto[]> {
    return Promise.resolve([]);
  }

  create(dto: CreateOrderDto): Promise<OrderResponseDto> {
    return Promise.resolve({ id: '1', title: dto.title });
  }
}
