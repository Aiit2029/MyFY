import type { ShopLanguage } from "@lib/market/preferences"

const messages = {
  payment: ["Payment", "支付", "Zahlung"],
  edit: ["Edit", "修改", "Ändern"],
  method: ["Payment method", "支付方式", "Zahlungsart"],
  details: ["Payment details", "支付详情", "Zahlungsdetails"],
  invoice: ["Manual / Trade Invoice Checkout", "手动开票结账", "Bestellung auf Rechnung"],
  gift: ["Gift card", "礼品卡", "Geschenkkarte"],
  alipay: ["Alipay", "支付宝", "Alipay"],
  how: ["Pay at Alipay. You’ll see the exact amount in CNY before leaving checkout.", "您将在支付宝付款。跳转前可查看确切的人民币应付金额。", "Sie zahlen bei Alipay. Den genauen Betrag in CNY sehen Sie, bevor Sie den Shop verlassen."],
  review: ["Review & Pay", "核对并付款", "Prüfen und bezahlen"],
  next: ["Continue to review", "继续核对订单", "Weiter zur Bestellübersicht"],
  choose: ["Select a payment method", "选择支付方式", "Zahlungsart auswählen"],
  none: ["No payment method is available. Please try again later or contact support.", "暂时没有可用的支付方式。请稍后再试或联系客服。", "Derzeit ist keine Zahlungsart verfügbar. Bitte versuchen Sie es später erneut oder kontaktieren Sie uns."],
  changed: ["Your payment selection is no longer current. Select a payment method again.", "原支付选择已失效，请重新选择支付方式。", "Ihre bisherige Auswahl ist nicht mehr gültig. Bitte wählen Sie erneut eine Zahlungsart."],
  cashier: ["Alipay official checkout", "支付宝官方收银台", "Offizielle Alipay-Kasse"],
  due: ["Amount due at Alipay", "支付宝应付金额", "Bei Alipay fälliger Betrag"],
  after: ["After you pay at Alipay, we’ll check the payment before confirming your order.", "在支付宝付款后，我们会核实款项，再确认您的订单。", "Nach Ihrer Zahlung bei Alipay prüfen wir den Zahlungseingang und bestätigen dann Ihre Bestellung."],
  submit: ["Place invoice order", "提交开票订单", "Auf Rechnung bestellen"],
  pay: ["Pay {amount} with Alipay", "使用支付宝支付 {amount}", "{amount} mit Alipay bezahlen"],
  incomplete: ["Complete your address and email, delivery selection, and payment method before placing your order.", "提交订单前，请填写地址和邮箱，并选择配送及支付方式。", "Bitte vervollständigen Sie Adresse, E-Mail, Versand- und Zahlungsart, bevor Sie bestellen."],
  failed: ["We couldn’t confirm this payment selection. Review your payment method and try again.", "未能确认此支付选择。请核对支付方式后再试。", "Die Zahlungsart konnte nicht bestätigt werden. Bitte überprüfen Sie Ihre Auswahl und versuchen Sie es erneut."],
  verifying: ["Confirming your Alipay payment", "正在核实支付宝付款", "Ihre Alipay-Zahlung wird geprüft"],
  checking: ["Checking your payment with Alipay…", "正在向支付宝查询支付结果……", "Ihr Zahlungsstatus wird bei Alipay abgefragt …"],
  pending: ["Awaiting Alipay confirmation", "等待支付宝确认", "Bestätigung von Alipay ausstehend"],
  waiting: ["Alipay hasn’t confirmed payment yet. We’ll check again shortly.", "支付宝尚未确认付款，稍后将自动重查。", "Alipay hat die Zahlung noch nicht bestätigt. Wir prüfen den Status gleich erneut."],
  retryLater: ["Alipay hasn’t confirmed payment yet. Check the status later; don’t pay again.", "暂未收到支付宝的付款确认。请稍后重查，不要重复付款。", "Die Bestätigung von Alipay steht noch aus. Bitte prüfen Sie den Status später und zahlen Sie nicht erneut."],
  attention: ["Payment not confirmed", "付款尚未确认", "Zahlung nicht bestätigt"],
  reference: ["The payment reference is missing or invalid. If you paid, contact support rather than paying again.", "付款参考号缺失或无效。如已付款，请联系客服，不要重复支付。", "Die Zahlungsreferenz fehlt oder ist ungültig. Wenn Sie bereits bezahlt haben, wenden Sie sich bitte an den Kundenservice."],
  verifyFailed: ["We couldn’t confirm payment for this cart. If you paid, retry in the browser you used at checkout or contact support.", "未能核实此购物车的付款。如已支付，请使用结账时的浏览器重试，或联系客服。", "Die Zahlung für diesen Warenkorb konnte nicht bestätigt werden. Falls Sie bezahlt haben, versuchen Sie es im ursprünglichen Browser erneut oder kontaktieren Sie uns."],
  retry: ["Re-check payment status", "重新查询支付结果", "Zahlungsstatus erneut prüfen"],
  back: ["Return to checkout", "返回结账", "Zurück zur Kasse"],
} as const

export const checkoutText = (language: ShopLanguage, key: keyof typeof messages) =>
  messages[key][language === "zh" ? 1 : language === "de" ? 2 : 0]
