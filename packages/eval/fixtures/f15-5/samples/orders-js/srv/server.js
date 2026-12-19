const cds = require('@sap/cds')
const express = require('express')

const app = express()
app.on('mount', () => {})

cds.on('bootstrap', (server) => {
  server.on('listening', () => {})
})

process.on('exit', () => {})

module.exports = cds.server
