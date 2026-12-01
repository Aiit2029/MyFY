const originalFetch = globalThis.fetch
globalThis.fetch = (resource, init) => {
  const url = new URL(typeof resource === 'string' || resource instanceof URL ? resource : resource.url)
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw new Error('Offline test: remote fetch denied')
  return originalFetch(resource, init)
}
