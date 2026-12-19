exports.onCancel = async function onCancel(req) {
  const { reason } = req.data
  return { ID: req.params[0], reason }
}

exports.onPreview = (req) => `Order ${req.params[0]}`
