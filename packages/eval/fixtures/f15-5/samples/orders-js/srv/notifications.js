const { EventEmitter } = require('node:events')

const bus = new EventEmitter()
bus.on('OrderSubmitted', (order) => order)

module.exports = function subscribe(emitter) {
  emitter.on('OrderSubmitted', (order) => order)
  return bus
}
