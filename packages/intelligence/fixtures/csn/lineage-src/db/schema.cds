namespace fssync.lineage;

using { Currency } from '@sap/cds/common';

aspect Audited {
  createdAt : Timestamp @cds.on.insert: $now;
  createdBy : String @cds.on.insert: $user;
}

aspect Named {
  name : String(111);
}

type Money : Decimal(15, 2);

entity Products : Audited, Named {
  key ID    : UUID;
  price     : Money;
  currency  : Currency;
  category  : Association to Categories;
}

entity Categories : Named {
  key ID    : Integer;
  products  : Association to many Products on products.category = $self;
}

entity AmbiguousBase {
  key ID : UUID;
  shared : String;
}
