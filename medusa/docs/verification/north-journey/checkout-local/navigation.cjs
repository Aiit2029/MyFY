const React = require('react')
exports.useParams = () => ({ countryCode: 'us' })
exports.usePathname = () => '/us/checkout'
exports.useSearchParams = () => new URLSearchParams('step=' + window.fixture.step)
exports.useRouter = () => ({ push(url) { window.fixture.navigate(new URL(url, 'http://localhost').searchParams.get('step')) } })
exports.default = function Link({ href, children, ...props }) {
  return React.createElement('a', { ...props, href, onClick(event) { event.preventDefault(); window.fixture.navigate(new URL(href, 'http://localhost').searchParams.get('step')) } }, children)
}
exports.__esModule = true
