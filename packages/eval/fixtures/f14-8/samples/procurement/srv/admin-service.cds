using { fssync.eval.procurement as proc } from '../db/schema';

service ProcurementAdminService @(path: '/admin') {
  entity Suppliers as projection on proc.Suppliers;
  entity Contracts as projection on proc.Contracts;
  entity Materials as projection on proc.Materials;
  entity Categories as projection on proc.Categories;
  entity PurchaseRequisitions as projection on proc.PurchaseRequisitions;

  action approveRequisition(requisition : PurchaseRequisitions:ID) returns PurchaseRequisitions;
  action cancelContract(contract : Contracts:ID, reason : String(200)) returns Contracts;
}

annotate ProcurementAdminService with @odata @requires: 'authenticated-user';
annotate ProcurementAdminService.approveRequisition with @title: 'Approve requisition';
