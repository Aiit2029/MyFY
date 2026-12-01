import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { completingAlipay, validateCompletingCart } from "../../modules/alipay-sandbox/complete"

completeCartWorkflow.hooks.validate(async ({ cart }) => { validateCompletingCart(cart, completingAlipay.getStore()) })
