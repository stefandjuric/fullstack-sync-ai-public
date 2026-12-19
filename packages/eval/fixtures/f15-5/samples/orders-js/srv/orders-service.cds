using { fssync.orders as db } from '../db/schema';

service OrdersService {
  entity Orders as projection on db.Orders actions {
    action   cancel(reason : String) returns Orders;
    function preview() returns String;
  };
  entity OrderItems as projection on db.OrderItems;
  entity Customers  as projection on db.Customers;

  action   submitOrder(customer : Integer, product : String, quantity : Integer) returns Integer;
  function countOpen() returns Integer;

  event OrderSubmitted {
    order : Integer;
  }
}
