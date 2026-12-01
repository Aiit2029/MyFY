exports.setAddresses = async (_state, form) => {
  const shipping = Object.fromEntries([...form.entries()].filter(([key]) => key.startsWith('shipping_address.')).map(([key, value]) => [key.slice(17), value]))
  window.fixture.update({ shipping_address: shipping, billing_address: shipping, email: form.get('email') })
  window.fixture.counts.address++
  window.fixture.navigate('delivery')
  return null
}
exports.setShippingMethod = async () => {
  window.fixture.counts.shipping++
  window.fixture.update({ shipping_methods: [{ id: 'fixture-shipping', shipping_option_id: 'fixture-standard', name: 'Free Standard Shipping', amount: 0 }] })
}
exports.initiatePaymentSession = async (_cart, input) => {
  if (!input.provider_id.startsWith('pp_alipay')) throw new Error('Fixture permits Alipay selection only')
  window.fixture.counts.session++
  window.fixture.update({ payment_collection: { payment_sessions: [{ provider_id: input.provider_id, status: 'pending', data: { mode: 'alipay_sandbox', cny_amount: '720.00', pay_url: null, wap_pay_url: null } }] } })
}
exports.placeOrder = async () => { window.fixture.counts.order++; throw new Error('Order completion forbidden in fixture') }
exports.calculatePriceForShippingOption = async () => { throw new Error('No calculated shipping in fixture') }
