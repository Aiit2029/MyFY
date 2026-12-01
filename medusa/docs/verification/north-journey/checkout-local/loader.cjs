const { createRequire } = require('node:module')
const path = require('node:path')
const ts = createRequire(path.resolve(__dirname, '../../../../storefront/package.json'))('typescript')
module.exports = source => ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText
