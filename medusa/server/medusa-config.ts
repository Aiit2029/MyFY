import { defineConfig, loadEnv, Modules } from "@medusajs/framework/utils"

loadEnv(process.env.NODE_ENV || "development", process.cwd())
for (const key of ["DATABASE_URL", "JWT_SECRET", "COOKIE_SECRET"]) {
  if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`)
}

const modules: Record<string, unknown>[] = []

// 1. Production Redis modules (Event Bus, Cache, Locking, Workflow Engine)
if (process.env.REDIS_URL) {
  const redisUrl = process.env.REDIS_URL
  modules.push(
    { resolve: "@medusajs/medusa/event-bus-redis", options: { redisUrl } },
    { resolve: "@medusajs/medusa/cache-redis", options: { redisUrl } },
    {
      resolve: "@medusajs/medusa/locking",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/locking-redis",
            id: "locking-redis",
            is_default: true,
            options: { redisUrl },
          },
        ],
      },
    },
    {
      resolve: "@medusajs/medusa/workflow-engine-redis",
      options: { redis: { redisUrl } },
    }
  )
}

// 2. Cloudflare R2 (S3-compatible object storage, acl: false required by R2)
if (
  process.env.R2_BUCKET &&
  process.env.R2_ENDPOINT &&
  process.env.R2_ACCESS_KEY_ID &&
  process.env.R2_SECRET_ACCESS_KEY
) {
  modules.push({
    resolve: "@medusajs/medusa/file",
    options: {
      providers: [
        {
          resolve: "@medusajs/medusa/file-s3",
          id: "r2",
          options: {
            file_url: process.env.R2_PUBLIC_URL || `${process.env.R2_ENDPOINT}/${process.env.R2_BUCKET}`,
            access_key_id: process.env.R2_ACCESS_KEY_ID,
            secret_access_key: process.env.R2_SECRET_ACCESS_KEY,
            region: process.env.R2_REGION || "auto",
            bucket: process.env.R2_BUCKET,
            endpoint: process.env.R2_ENDPOINT,
            prefix: process.env.R2_PREFIX || "myfy/",
            acl: false,
            additional_client_config: { forcePathStyle: true },
          },
        },
      ],
    },
  })
}

// 3. Alipay payment provider (production OpenAPI, sandbox OpenAPI, or signed simulator fallback)
if (process.env.ALIPAY_ENABLED !== "false") {
  const usdRate = Number(process.env.ALIPAY_USD_TO_CNY_RATE || "7.20")
  const eurRate = Number(process.env.ALIPAY_EUR_TO_CNY_RATE || "7.80")
  modules.push({
    resolve: "@medusajs/medusa/payment",
    options: {
      providers: [
        {
          resolve: "./src/modules/alipay-sandbox",
          id: "alipay-sandbox",
          options: {
            appId: process.env.ALIPAY_APP_ID,
            privateKey: process.env.ALIPAY_PRIVATE_KEY,
            alipayPublicKey: process.env.ALIPAY_PUBLIC_KEY,
            env: process.env.ALIPAY_ENV === "production" ? "production" : "sandbox",
            gatewayUrl: process.env.ALIPAY_GATEWAY_URL,
            notifyUrl: process.env.ALIPAY_NOTIFY_URL,
            returnUrl: process.env.ALIPAY_RETURN_URL,
            webhookSecret: process.env.ALIPAY_WEBHOOK_SECRET || process.env.JWT_SECRET,
            demoSimulator: process.env.ALIPAY_DEMO_SIMULATOR !== "false",
            usdToCnyRate: Number.isFinite(usdRate) && usdRate > 0 ? usdRate : 7.2,
            eurToCnyRate: Number.isFinite(eurRate) && eurRate > 0 ? eurRate : 7.8,
            currencyMode: process.env.ALIPAY_CURRENCY_MODE === "passthrough" ? "passthrough" : "cny_convert",
          },
        },
      ],
    },
  })
}

// 4. Mailpit SMTP transactional notification provider
if (process.env.MAILPIT_HOST) {
  modules.push({
    resolve: "@medusajs/medusa/notification",
    options: {
      providers: [
        {
          resolve: "./src/modules/mailpit-notification",
          id: "mailpit",
          options: {
            channels: ["email"],
            host: process.env.MAILPIT_HOST,
            port: Number(process.env.MAILPIT_PORT || 1025),
            from: process.env.MAILPIT_FROM || "orders@myfy.demo",
          },
        },
      ],
    },
  })
}

void Modules

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    ...(process.env.REDIS_URL ? { redisUrl: process.env.REDIS_URL } : {}),
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET!,
      cookieSecret: process.env.COOKIE_SECRET!,
    },
  },
  ...(modules.length ? { modules } : {}),
})
