const cds = require('@sap/cds')

module.exports = class OrdersService extends cds.ApplicationService {
  init() {
    this.on('submitOrder', async () => 0)
    return super.init()
  }
}
