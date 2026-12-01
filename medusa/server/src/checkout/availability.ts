export const isCheckoutPaused = (env: Record<string, string | undefined> = process.env) =>
  env.MYFY_CHECKOUT_PAUSED === "true"
