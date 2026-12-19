import cds from '@sap/cds';

// Same file name as srv/catalog-service.cds, but not its sibling: CAP does not load it.
export default class extends cds.ApplicationService {
  init() {
    this.on('READ', 'Products', async () => []);
    return super.init();
  }
}
