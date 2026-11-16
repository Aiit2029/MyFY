// Isolated temporary copies exercise npm lifecycle hooks without changing live themes.
const {
  mkdtempSync,
  cpSync,
  symlinkSync,
  readFileSync,
  writeFileSync,
  rmSync,
} = require("fs")
const { spawnSync } = require("child_process")
const root = require("node:path").resolve(__dirname, "..")
const dir = mkdtempSync("/tmp/task07-negative-")
try {
  for (const file of [
    "package.json",
    "check-env-variables.js",
    "scripts",
    "src/themes",
    "public/themes",
  ])
    cpSync(root + "/" + file, dir + "/" + file, { recursive: true })
  symlinkSync(root + "/node_modules", dir + "/node_modules")
  const theme = dir + "/src/themes/test-shop-a.ts",
    original = readFileSync(theme, "utf8")
  for (const kind of ["unset", "unknown", "invalid", "missing-logo"]) {
    writeFileSync(
      theme,
      kind === "invalid"
        ? original.replace('primary: "#1769aa"', 'primary: "bad"')
        : original
    )
    if (kind === "missing-logo")
      rmSync(dir + "/public/themes/test-shop-a/logo.svg")
    for (const command of ["dev", "build", "start"]) {
      const env = {
        ...process.env,
        NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "TEST_SYNTHETIC",
        NEXT_PUBLIC_SHOP_THEME:
          kind === "unknown" ? "does-not-exist" : "test-shop-a",
      }
      if (kind === "unset") delete env.NEXT_PUBLIC_SHOP_THEME
      const r = spawnSync("npm", ["run", command], {
        cwd: dir,
        env,
        encoding: "utf8",
      })
      const msg = (r.stdout + r.stderr)
        .split("\n")
        .filter((l) => /^(Invalid theme|Unknown NEXT)/.test(l))
      console.log(`${command} / ${kind}: exit ${r.status}; ${msg.join(" ")}`)
      if (r.status !== 1 || msg.length !== 1)
        throw Error("Unexpected negative result")
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
