import { createConnection } from "node:net"

export interface SmtpMessage {
  host: string
  port: number
  from: string
  to: string
  subject: string
  html: string
  text?: string
  timeoutMs?: number
}

function sanitizeHeader(v: string): string {
  return v.replace(/[\r\n]+/g, " ").trim()
}

function encodeSubject(subject: string): string {
  const clean = sanitizeHeader(subject)
  return /^[\x20-\x7e]*$/.test(clean)
    ? clean
    : `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`
}

function dotStuff(body: string): string {
  return body.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..")
}

/**
 * Minimal zero-dependency RFC 5321 SMTP client targeting Mailpit (port 1025)
 * or local relay servers for demo/transactional notifications.
 */
export function sendSmtpMail(msg: SmtpMessage): Promise<{ messageId: string }> {
  const from = sanitizeHeader(msg.from)
  const to = sanitizeHeader(msg.to)
  if (!from || !to) return Promise.reject(new Error("SMTP from and to addresses are required"))

  const messageId = `<myfy-${Date.now()}-${Math.random().toString(16).slice(2, 10)}@myfy.local>`
  const boundary = `myfy_${Date.now().toString(16)}`
  const plain = msg.text || msg.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()

  const payload = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeSubject(msg.subject)}`,
    `Message-ID: ${messageId}`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    Buffer.from(plain, "utf8").toString("base64"),
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    Buffer.from(msg.html, "utf8").toString("base64"),
    ``,
    `--${boundary}--`,
  ].join("\r\n")

  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: msg.host, port: msg.port })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error("SMTP timeout"))
    }, msg.timeoutMs ?? 5000)

    let buffer = ""
    let step = 0
    const commands = [
      `EHLO myfy.local`,
      `MAIL FROM:<${from}>`,
      `RCPT TO:<${to}>`,
      `DATA`,
      `${dotStuff(payload)}\r\n.`,
      `QUIT`,
    ]
    const expectedCodes = [220, 250, 250, 250, 354, 250]

    const finish = (err?: Error) => {
      clearTimeout(timer)
      socket.removeAllListeners()
      socket.end()
      if (err) reject(err)
      else resolve({ messageId })
    }

    socket.on("error", (err) => finish(err))
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8")
      const lines = buffer.split("\r\n")
      buffer = lines.pop() ?? ""
      for (const line of lines) {
        if (!line || /^\d{3}-/.test(line)) continue
        const code = Number(line.slice(0, 3))
        if (step >= expectedCodes.length) {
          finish()
          return
        }
        if (code !== expectedCodes[step]) {
          finish(new Error(`SMTP step ${step} unexpected response: ${line}`))
          return
        }
        const cmd = commands[step]
        step++
        socket.write(`${cmd}\r\n`)
        if (step === commands.length) {
          finish()
          return
        }
      }
    })
  })
}
