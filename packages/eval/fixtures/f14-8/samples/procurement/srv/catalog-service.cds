using { fssync.eval.procurement as proc } from '../db/schema';

service ProcurementCatalogService @(path: '/catalog') {
  @readonly entity Suppliers as projection on proc.Suppliers {
    ID, name, country, rating
  };
  @readonly entity Materials as projection on proc.Materials {
    *, category.name as categoryName
  };
  @readonly entity CatalogItems as projection on proc.CatalogItems {
    *,
    material.name as materialName,
    supplier.name as supplierName
  };

  function findSuppliersByCountry(country : String(2)) returns array of Suppliers;
}

annotate ProcurementCatalogService with @odata;
