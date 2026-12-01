import "server-only"

export const isCheckoutPaused = () => process.env.MYFY_CHECKOUT_PAUSED === "true"
