using { fssync.lineage as db } from '../db/schema';

service CatalogService {
  entity Products as projection on db.Products {
    *,
    name as productName,
    price
  } excluding { createdBy };

  entity Categories as projection on db.Categories;
}

service AdminService {
  entity Products as projection on db.Products;
  entity Categories as projection on db.Categories;
}
