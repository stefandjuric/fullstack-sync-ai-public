const cds = require('@sap/cds')
const handlers = require('./lib/order-handlers')
const { onCancel } = require('./lib/order-handlers')

module.exports = cds.service.impl(async function (srv) {
  const { Orders, OrderItems } = srv.entities

  srv.before('CREATE', 'Orders', validateOrder)

  srv.before(['CREATE', 'UPDATE'], OrderItems, async (req) => {
    if (!req.data.quantity) req.error(400, 'quantity required')
  })

  srv.on('submitOrder', async (req) => {
    const { customer, product, quantity } = req.data
    return { customer, product, quantity }
  })

  srv.on('cancel', Orders, onCancel)

  srv.on('preview', 'Orders', handlers.onPreview)

  srv.on('countOpen', countOpen)

  srv.after('READ', 'Orders', (orders, req) => {
    for (const order of orders ?? []) order.status ??= req.locale
  })

  this.on('OrderSubmitted', async (msg) => {
    return msg.data.order
  })

  srv.on('*', (req, next) => next())

  srv.on('notDeclared', async (req) => req.reply(null))

  if (process.env.FSSYNC_AUDIT) {
    srv.after('UPDATE', 'Orders', audit)
  }

  const REMOVE = 'DELETE'
  srv.before(REMOVE, 'Customers', async (req) => req.reject(403))

  srv.before(eventFor(srv), 'Orders', async () => {})

  for (const entity of ['Orders', 'OrderItems']) {
    srv.after('READ', entity, async () => {})
  }

  function nested(srv) {
    srv.on('READ', 'Customers', async () => [])
  }
  nested(srv)

  ;[1].forEach(function () {
    this.on('READ', 'Orders', async () => [])
  })
})

async function validateOrder(req) {
  if (!req.data.customer_ID) req.error(400, 'customer required')
}

const countOpen = async (req) => {
  return req.query ? 0 : 1
}

function audit(result, req) {
  return req.user
}

function eventFor(srv) {
  return srv.name.endsWith('Service') ? 'UPDATE' : 'CREATE'
}
