import { test } from "node:test"
import assert from "node:assert/strict"
import { createServer } from "node:net"
import { sendSmtpMail } from "./smtp"

test("Mailpit SMTP client sends UTF-8 multipart MIME email over raw TCP", async () => {
  let received = ""
  const server = createServer((socket) => {
    let inData = false
    socket.write("220 mailpit.test ESMTP\r\n")
    socket.on("data", (chunk) => {
      const text = chunk.toString("utf8")
      received += text
      if (inData) {
        if (received.includes("\r\n.\r\n")) {
          inData = false
          socket.write("250 2.0.0 Ok queued\r\n")
        }
        return
      }
      for (const line of text.split("\r\n").filter(Boolean)) {
        if (line.startsWith("EHLO") || line.startsWith("MAIL FROM") || line.startsWith("RCPT TO")) {
          socket.write("250 Ok\r\n")
        } else if (line === "DATA") {
          inData = true
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n")
        } else if (line === "QUIT") {
          socket.write("221 Bye\r\n")
          socket.end()
        }
      }
    })
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as { port: number }).port
  try {
    const res = await sendSmtpMail({
      host: "127.0.0.1",
      port,
      from: "orders@myfy.demo",
      to: "buyer@example.com",
      subject: "MyFY 订单确认 #1001",
      html: "<h1>订单已确认</h1><p>总额 $199.00</p>",
    })
    assert.match(res.messageId, /^<myfy-/)
    assert.ok(received.includes("MAIL FROM:<orders@myfy.demo>"))
    assert.ok(received.includes("RCPT TO:<buyer@example.com>"))
    assert.ok(received.includes("Subject: =?UTF-8?B?"))
    assert.ok(received.includes("Content-Type: text/html"))
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
