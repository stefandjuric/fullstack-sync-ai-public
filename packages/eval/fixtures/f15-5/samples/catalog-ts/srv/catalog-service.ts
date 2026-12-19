import cds from '@sap/cds';
import { onRestock } from './handlers/stock';

export class CatalogService extends cds.ApplicationService {
  async init() {
    const { Products, Categories } = this.entities;

    this.before('READ', Products, this.limitPageSize);

    this.on('addToWishlist', Products, async (req: any) => {
      return { product: req.params[0], user: req.user.id };
    });

    this.on('restock', onRestock);

    this.after('each', Products, (product: any) => {
      product.title = product.title?.trim();
    });

    this.on(['StockLow'], async (msg: any) => msg.data.product);

    this.before('*', Categories, async (req: any) => req.data);

    this.on('discontinue', Products, async () => null);

    return super.init();
  }

  limitPageSize(req: any) {
    req.query.SELECT.limit ??= { rows: { val: 50 } };
  }
}

export class AdminCatalogService extends cds.ApplicationService {
  init() {
    this.on('discontinue', 'Products', async (req: any) => {
      const { ID } = req.data;
      return ID;
    });

    this.before('UPDATE', 'Products', async (req: any) => req.data.price);

    this.before('UPDATE', 'Products', async (req: any) => req.data.stock);

    this.after(['CREATE', 'UPDATE'], ['Products', 'Categories'], async () => {});

    return super.init();
  }
}
