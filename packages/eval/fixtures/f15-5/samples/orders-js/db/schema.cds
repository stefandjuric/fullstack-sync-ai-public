namespace fssync.orders;

aspect Tracked {
  createdAt : Timestamp;
  createdBy : String(80);
}

entity Orders : Tracked {
  key ID       : Integer;
      status   : String(20);
      total    : Decimal(9, 2);
      customer : Association to Customers;
      items    : Composition of many OrderItems
                   on items.order = $self;
}

entity OrderItems {
  key ID       : Integer;
      order    : Association to Orders;
      product  : String(40);
      quantity : Integer;
}

entity Customers {
  key ID   : Integer;
      name : String(80);
}
