using { fssync.catalog as db } from '../db/schema';

service CatalogService {
  @readonly
  entity Products as projection on db.Products actions {
    action addToWishlist();
  };
  entity Categories as projection on db.Categories;

  action restock(product : Integer, amount : Integer);

  event StockLow {
    product : Integer;
    stock   : Integer;
  }
}

service AdminCatalogService {
  entity Products as projection on db.Products actions {
    action discontinue();
  };
  entity Categories as projection on db.Categories;
}
