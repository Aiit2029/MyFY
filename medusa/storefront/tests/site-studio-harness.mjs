import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { runInNewContext } from "node:vm"
import ts from "typescript"

const root = fileURLToPath(new URL("../src/", import.meta.url))
const require = createRequire(import.meta.url)
export const defaults = JSON.parse(readFileSync(resolve(root, "modules/site-studio/defaults.json"), "utf8"))
export const fixture = () => structuredClone(defaults.north)

export function loadStudio(entry, { stubs = {}, env = {}, fetch = () => { throw new Error("Unexpected external call") } } = {}) {
  function loadFile(base) {
    const path = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.tsx`].find(item => existsSync(item) && /\.(?:[tj]sx?|json)$/.test(item))
    if (!path) throw new Error(`Studio module not found: ${base}`)
    if (path.endsWith(".json")) return { default: JSON.parse(readFileSync(path, "utf8")) }
    const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } })
    const exports = {}
    runInNewContext(outputText, { exports, URL, URLSearchParams, fetch, AbortSignal, Intl, process: { env },
      require(name) {
        if (name === "server-only") return {}
        if (Object.hasOwn(stubs, name)) return stubs[name]
        if (name.endsWith(".module.css")) return { default: new Proxy({}, { get: (_, key) => String(key) }) }
        if (name.startsWith(".")) return loadFile(resolve(dirname(path), name))
        if (name.startsWith("@modules/site-studio/") || name.startsWith("@lib/")) return loadFile(resolve(root, name.slice(1)))
        return require(name)
      },
    })
    return exports
  }
  return loadFile(resolve(root, entry))
}
