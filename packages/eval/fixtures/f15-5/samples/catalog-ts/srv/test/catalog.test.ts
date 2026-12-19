import cds from '@sap/cds';

export class CatalogService extends cds.ApplicationService {
  init() {
    this.on('restock', async () => 'test double');
    return super.init();
  }
}
