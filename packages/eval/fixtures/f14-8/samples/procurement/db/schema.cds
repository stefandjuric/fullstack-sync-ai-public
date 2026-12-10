using { Currency, cuid, managed, sap } from '@sap/cds/common';
namespace fssync.eval.procurement;

type Money : Decimal(15,2);

entity Suppliers : managed, cuid {
  name         : String(120) @mandatory;
  country      : String(2);
  rating       : Integer @assert.range: [1,5];
  contracts    : Composition of many Contracts on contracts.supplier = $self;
  catalogItems : Association to many CatalogItems on catalogItems.supplier = $self;
}

entity Contracts : managed, cuid {
  supplier     : Association to Suppliers @mandatory;
  title        : String(200) @mandatory;
  status       : String(20) enum { draft; active; expired; cancelled };
  startDate    : Date;
  endDate      : Date;
  currency     : Currency;
  lines        : Composition of many ContractLines on lines.contract = $self;
}

entity ContractLines : cuid {
  contract     : Association to Contracts @mandatory;
  material     : Association to Materials @mandatory;
  quantity     : Integer @mandatory;
  unitPrice    : Money;
}

entity Materials : managed, cuid {
  sku          : String(40) @mandatory;
  name         : String(160) @mandatory;
  category     : Association to Categories;
  catalogItems : Composition of many CatalogItems on catalogItems.material = $self;
}

entity Categories : sap.common.CodeList {
  key code     : String(20);
  parent       : Association to Categories;
  children     : Composition of many Categories on children.parent = $self;
}

entity CatalogItems : managed, cuid {
  supplier     : Association to Suppliers @mandatory;
  material     : Association to Materials @mandatory;
  listPrice    : Money;
  currency     : Currency;
  available    : Boolean default true;
}

entity PurchaseRequisitions : managed, cuid {
  requester    : String(80) @mandatory;
  status       : String(20) enum { open; approved; rejected; ordered };
  currency     : Currency;
  items        : Composition of many PurchaseRequisitionItems on items.requisition = $self;
}

entity PurchaseRequisitionItems : cuid {
  requisition  : Association to PurchaseRequisitions @mandatory;
  material     : Association to Materials @mandatory;
  quantity     : Integer @mandatory;
  estimatedPrice : Money;
  preferredSupplier : Association to Suppliers;
}

annotate Suppliers with @title: 'Suppliers';
annotate Materials with @title: 'Materials';
annotate PurchaseRequisitions with {
  requester @title: 'Requester';
};
