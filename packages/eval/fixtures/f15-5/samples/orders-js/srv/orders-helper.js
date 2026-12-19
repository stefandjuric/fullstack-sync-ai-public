function register(srv) {
  srv.on('READ', 'Orders', async () => [])
}

module.exports = { register }
