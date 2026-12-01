const fs = require("node:fs")
const path = require("node:path")
const { spawn } = require("node:child_process")

const lab = "E:\\MyFY-Studio-Lab"
const source = path.resolve(__dirname, "../server")
const read = name => fs.readFileSync(path.join(lab, name), "utf8").trim()
const mode = process.argv[2]
const release = ["build-shop", "serve-shop"].includes(mode) ? process.argv[4] : ["build-admin", "serve-admin"].includes(mode) ? process.argv[3] : undefined
if (release && !/^[a-z][a-z0-9-]{0,38}$/.test(release)) throw Error("Invalid local build name")
const buildRoot = release ? path.join(lab, "builds", release) : lab
const server = path.join(buildRoot, "server")
const node = process.env.NODE_REPL_NODE_PATH || process.execPath
const idsFile = path.join(lab, "shops.json")
const shops = fs.existsSync(idsFile) ? JSON.parse(read("shops.json")) : {}
const origins = ["http://127.0.0.1:4910", "http://localhost:4911", "http://localhost:4912"]
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(?:path|pathext|systemroot|windir|comspec|temp|tmp|userprofile|localappdata|appdata|number_of_processors|processor_architecture|programfiles(?:\(x86\))?)$/i.test(key)))
Object.assign(env, {
  DATABASE_URL: `postgres://studio_admin:${read("database.password")}@127.0.0.1:55439/myfy_studio_lab?sslmode=disable`,
  JWT_SECRET: read("jwt.secret"), COOKIE_SECRET: read("cookie.secret"),
  ADMIN_EMAIL: "owner@studio.test", ADMIN_PASSWORD: read("admin.password"),
  ADMIN_CORS: origins[0], STORE_CORS: origins.join(","), AUTH_CORS: origins.join(","),
  STUDIO_NORTH_CHANNEL_ID: shops.north?.channel || "", STUDIO_CRAFT_CHANNEL_ID: shops.craft?.channel || "",
  STUDIO_NORTH_URL: origins[1], STUDIO_CRAFT_URL: origins[2], STUDIO_ADMIN_ORIGIN: origins[0],
  MEDUSA_BACKEND_URL: origins[0], NEXT_PUBLIC_MEDUSA_BACKEND_URL: origins[0], DISABLE_MEDUSA_TELEMETRY: "true", NEXT_TELEMETRY_DISABLED: "1", ALIPAY_ENABLED: "false", STUDIO_LAB: "1",
})

function copyEntry(from, to) {
  const stat = fs.lstatSync(from)
  if (stat.isSymbolicLink()) throw Error(`Unexpected link in source: ${from}`)
  if (stat.isDirectory()) {
    fs.mkdirSync(to, { recursive: true })
    for (const item of fs.readdirSync(from)) copyEntry(path.join(from, item), path.join(to, item))
  } else if (stat.isFile()) fs.writeFileSync(to, fs.readFileSync(from))
  else throw Error(`Unexpected input: ${from}`)
}

function syncServer() {
  fs.mkdirSync(server, { recursive: true })
  for (const entry of ["src", "package.json", "package-lock.json", "tsconfig.json", "medusa-config.ts"]) copyEntry(path.join(source, entry), path.join(server, entry))
  fs.appendFileSync(path.join(server, "medusa-config.ts"), '\nif (process.env.STUDIO_LAB !== "1" || process.env.ADMIN_CORS !== "http://127.0.0.1:4910" || new URL(process.env.DATABASE_URL!).host !== "127.0.0.1:55439") throw new Error("Local studio lab only")\nmodule.exports.projectConfig.cookieOptions = { secure: false, sameSite: "lax", httpOnly: true }\n')
  if (!fs.existsSync(path.join(server, "node_modules"))) fs.symlinkSync(path.join(source, "node_modules"), path.join(server, "node_modules"), "junction")
}

function child(args, cwd, label, childEnv = env) {
  const logfile = path.join(lab, `${label}.log`)
  const log = fs.openSync(logfile, "w")
  const task = spawn(node, args, { cwd, env: childEnv, windowsHide: true, stdio: ["ignore", log, log] })
  fs.closeSync(log)
  task.on("error", error => { console.error(error.message); process.exitCode = 1 })
  task.on("exit", code => { console.log(`${label}: exit ${code}; private log: ${logfile}`); process.exitCode = code ?? 1 })
}

if (["migrate", "seed", "markets", "build-admin", "serve-admin"].includes(mode)) {
  if (mode !== "serve-admin") syncServer()
  const args = { migrate: ["db:migrate"], seed: ["exec", "./src/scripts/seed-myfy.ts"], markets: ["exec", "./src/scripts/seed-studio-lab.ts"], "build-admin": ["build"], "serve-admin": ["start", "--host", "127.0.0.1", "--port", "4910"] }[mode]
  const cwd = mode === "serve-admin" ? path.join(server, ".medusa/server") : server
  child([path.join(source, "node_modules/@medusajs/cli/cli.js"), ...args], cwd, mode)
} else if (mode === "export-sites") {
  const { Client } = require(path.join(source, "node_modules/pg"))
  ;(async () => {
    const client = new Client({ connectionString: env.DATABASE_URL })
    await client.connect()
    try {
      const { rows } = await client.query("select c.id as channel, c.name, k.token from sales_channel c join publishable_api_key_sales_channel l on l.sales_channel_id=c.id join api_key k on l.publishable_key_id=k.id where c.deleted_at is null and k.deleted_at is null and k.revoked_at is null and c.name in ('TEST Shop A','TEST Shop B') and k.title=c.name")
      if (rows.length !== 2 || new Set(rows.map(row => row.name)).size !== 2) throw Error("Studio lab channel mapping incomplete")
      fs.writeFileSync(idsFile, JSON.stringify(Object.fromEntries(rows.map(row => [row.name.endsWith(" A") ? "north" : "craft", { channel: row.channel, key: row.token }])), null, 2))
      console.log("Two local publishable keys mapped without printing credentials.")
    } finally { await client.end() }
  })().catch(error => { console.error(error.message); process.exitCode = 1 })
} else if (["build-shop", "serve-shop"].includes(mode) && ["north", "craft"].includes(process.argv[3])) {
  const site = process.argv[3], port = site === "north" ? 4911 : 4912
  const front = path.resolve(__dirname, "../storefront"), dest = path.join(buildRoot, `shop-${site}`)
  if (!shops[site]?.key) throw Error("Load both local catalog keys before building")
  if (mode === "build-shop") {
    fs.mkdirSync(dest, { recursive: true })
    for (const entry of ["src","public","scripts","tools","check-env-variables.js","package.json","package-lock.json","tsconfig.json","next.config.js","postcss.config.js","tailwind.config.js"]) copyEntry(path.join(front,entry),path.join(dest,entry))
    if (!fs.existsSync(path.join(dest,"node_modules"))) fs.symlinkSync(path.join(front,"node_modules"), path.join(dest,"node_modules"), "junction")
  }
  const config = { ...env, NODE_ENV:"production", NEXT_DIST_DIR:".next", NEXT_PUBLIC_SHOP_THEME:`forlz-${site}`, NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY:shops[site].key, NEXT_PUBLIC_DEFAULT_REGION:"us", NEXT_PUBLIC_BASE_URL:`http://localhost:${port}` }
  for (const key of ["ADMIN_PASSWORD","ADMIN_EMAIL","DATABASE_URL","JWT_SECRET","COOKIE_SECRET"]) delete config[key]
  child([path.join(front,"node_modules/next/dist/bin/next"), ...(mode==="build-shop"?["build","--webpack"]:["start","--hostname","127.0.0.1","--port",String(port)])],dest,`${mode}-${site}`,config)
} else throw Error("Use migrate, seed, markets, export-sites, build-admin, serve-admin, or build-shop/serve-shop north|craft. Local isolated lab only.")
