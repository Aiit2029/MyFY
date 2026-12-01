import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { teamOrigin } from "./policy"

export const sessionSeconds = 4 * 60 * 60
const cookieName = "myfy_team_session"
const fallbackSalt = randomBytes(16)
const fallbackKey = randomBytes(32)

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
    if (error) reject(error)
    else resolve(key)
  }))
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16), key = await derive(password, salt)
  return `scrypt-v1$${salt.toString("hex")}$${key.toString("hex")}`
}

export async function verifyPassword(password: string, hash: string | null | undefined) {
  const parts = hash?.match(/^scrypt-v1\$([0-9a-f]{32})\$([0-9a-f]{64})$/)
  const salt = parts ? Buffer.from(parts[1], "hex") : fallbackSalt
  const expected = parts ? Buffer.from(parts[2], "hex") : fallbackKey
  return timingSafeEqual(await derive(password, salt), expected) && !!parts
}

export function readToken(header: string | undefined): string | null {
  const prefix = `${cookieName}=`
  const cookies = (header || "").split(";").map(part => part.trim()).filter(part => part.startsWith(prefix))
  if (cookies.length !== 1) return null
  const token = cookies[0].slice(prefix.length)
  return /^[a-f0-9]{64}$/.test(token) ? token : null
}

export const tokenDigest = (token: string) => createHash("sha256").update(token).digest("hex")

export function sessionCookie(token: string | null, env = process.env as Record<string, string | undefined>) {
  const secure = teamOrigin(env).protocol === "https:" ? "; Secure" : ""
  return `${cookieName}=${token || ""}; Path=/team-api; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionSeconds : 0}${secure}`
}
