const checkEnvVariables = require("./check-env-variables")

checkEnvVariables()

/**
 * Medusa Cloud-related environment variables
 */
const rawBackendUrl =
  process.env.MEDUSA_BACKEND_URL || process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL
const backendUrl = rawBackendUrl ? new URL(rawBackendUrl) : null
const backendImages = backendUrl && backendUrl.hostname !== "localhost" && ["http:", "https:"].includes(backendUrl.protocol)
  ? [{ protocol: backendUrl.protocol.slice(0, -1), hostname: backendUrl.hostname, port: backendUrl.port }] : []
const S3_HOSTNAME = process.env.MEDUSA_CLOUD_S3_HOSTNAME
const S3_PATHNAME = process.env.MEDUSA_CLOUD_S3_PATHNAME
const R2_HOSTNAME = process.env.NEXT_PUBLIC_R2_HOSTNAME
const distDir =
  process.env.NEXT_DIST_DIR ||
  (process.env.PORT === "8001"
    ? ".next/shop-b"
    : process.env.PORT && process.env.PORT !== "8000"
      ? `.next/port-${process.env.PORT}`
      : ".next/shop-a")

/**
 * @type {import('next').NextConfig}
 */
const nextConfig = {
  reactStrictMode: true,
  // Resolve metadata/notFound before streaming, including ordinary browser UAs.
  htmlLimitedBots: /.*/,
  agentRules: false,
  devIndicators: false,
  distDir,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "Link", value: '</.well-known/ucp>; rel="ucp"' }],
      },
      {
        source: "/:countryCode/products/:handle",
        headers: [{ key: "Vary", value: "Accept" }],
      },
    ]
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/:countryCode/products/:handle([^/.]+).md",
          destination: "/:countryCode/products/:handle/markdown",
        },
        {
          source: "/:countryCode/products/:handle([^/.]+)",
          has: [{ type: "header", key: "accept", value: ".*text/markdown.*" }],
          destination: "/:countryCode/products/:handle/markdown",
        },
      ],
    }
  },
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "cdn.shopify.com" },
      ...backendImages,
      {
        protocol: "http",
        hostname: "localhost",
      },
      {
        protocol: "https",
        hostname: "*.s3.*.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "*.s3.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "*.r2.dev",
      },
      {
        protocol: "https",
        hostname: "*.r2.cloudflarestorage.com",
      },
      ...(R2_HOSTNAME
        ? [{ protocol: "https", hostname: R2_HOSTNAME }]
        : []),
      ...(S3_HOSTNAME && S3_PATHNAME
        ? [
            {
              protocol: "https",
              hostname: S3_HOSTNAME,
              pathname: S3_PATHNAME,
            },
          ]
        : []),
    ],
  },
}

module.exports = nextConfig
