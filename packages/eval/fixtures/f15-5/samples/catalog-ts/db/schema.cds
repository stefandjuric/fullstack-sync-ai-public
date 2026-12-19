namespace fssync.catalog;

entity Products {
  key ID       : Integer;
      title    : String(120);
      price    : Decimal(9, 2);
      stock    : Integer;
      category : Association to Categories;
}

entity Categories {
  key ID   : Integer;
      name : String(80);
}

entity Reviews {
  key ID      : Integer;
      product : Association to Products;
      rating  : Integer;
      text    : String(500);
}
