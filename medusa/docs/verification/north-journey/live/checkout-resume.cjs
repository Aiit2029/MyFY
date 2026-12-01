const { run } = require("./checkout-once.cjs")
run({ resume: true }).catch(() => { console.error("Resume not started: existing lock or local setup failure."); process.exitCode = 1 })
