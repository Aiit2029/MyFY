const React = require('react')
const { createRoot } = require('react-dom/client')
const Summary = require('../../../../storefront/src/modules/cart/templates/summary.tsx').default
const Addresses = require('../../../../storefront/src/modules/checkout/components/addresses/index.tsx').default
const Shipping = require('../../../../storefront/src/modules/checkout/components/shipping/index.tsx').default
const Payment = require('../../../../storefront/src/modules/checkout/components/payment/index.tsx').default
const Review = require('../../../../storefront/src/modules/checkout/components/review/index.tsx').default
const initial = { id: 'fixture-cart', currency_code: 'usd', total: 100, subtotal: 100, shipping_total: 0, tax_total: 0, discount_total: 0, items: [{ id: 'fixture-item', title: 'Synthetic pendant', quantity: 1, unit_price: 100 }], shipping_methods: [], region: { id: 'fixture-region', currency_code: 'usd', countries: [{ iso_2: 'us', display_name: 'United States' }] } }
window.fixture = { counts: { address: 0, shipping: 0, session: 0, order: 0 } }
function App() {
  const [cart, setCart] = React.useState(initial)
  const [step, setStep] = React.useState('cart')
  window.fixture.step = step
  window.fixture.navigate = setStep
  window.fixture.update = patch => setCart(previous => ({ ...previous, ...patch }))
  return React.createElement('main', null,
    React.createElement('h1', null, 'Offline checkout component fixture'),
    step === 'cart' ? React.createElement(React.Fragment, null, React.createElement('p', { 'data-testid': 'fixture-cart-item' }, 'Synthetic pendant × 1 — $100'), React.createElement(Summary, { cart })) : React.createElement(React.Fragment, null,
      React.createElement(Addresses, { cart, customer: null }),
      React.createElement(Shipping, { cart, availableShippingMethods: [{ id: 'fixture-standard', name: 'Free Standard Shipping', price_type: 'flat', amount: 0 }] }),
      React.createElement(Payment, { cart, availablePaymentMethods: [{ id: 'pp_alipay_sandbox' }] }),
      React.createElement(Review, { cart })))
}
createRoot(document.getElementById('root')).render(React.createElement(App))
