using { fssync.lineage.Products } from '../db/schema';

extend Products with {
  sku : String(32);
}

annotate Products with {
  sku @title: 'Stock Keeping Unit';
}
