import type { CreateOrderDto, OrderResponseDto } from './orders.dto';
import type { OrdersService } from './orders.service';

@Controller('api/orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  list(): Promise<OrderResponseDto[]> {
    return this.ordersService.list();
  }

  @Post()
  create(@Body() dto: CreateOrderDto): Promise<OrderResponseDto> {
    return this.ordersService.create(dto);
  }
}
