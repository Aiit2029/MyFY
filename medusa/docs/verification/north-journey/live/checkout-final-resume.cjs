const { run } = require("./checkout-once.cjs")
run({ resume: true, finalResume: true }).catch(() => { console.error("Final resume not started: existing lock or local setup failure."); process.exitCode = 1 })
