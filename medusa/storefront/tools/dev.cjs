// Cross-platform launcher. PORT selects an isolated Next build/cache directory.
const { spawn } = require("node:child_process")
const child = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--webpack", "-p", process.env.PORT || "8000"], { stdio: "inherit", env: process.env })
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal))
child.on("exit", code => process.exit(code ?? 0))
