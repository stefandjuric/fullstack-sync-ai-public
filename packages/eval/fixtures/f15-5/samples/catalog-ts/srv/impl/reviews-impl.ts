import cds from '@sap/cds';

export default class extends cds.ApplicationService {
  init() {
    this.on('flag', async (req: any) => req.data.review);

    this.before('CREATE', 'Reviews', async (req: any) => {
      if (req.data.rating > 5) req.error(400, 'rating out of range');
    });

    return super.init();
  }
}
