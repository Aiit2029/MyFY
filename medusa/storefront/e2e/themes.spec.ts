import { test, expect } from "@playwright/test"
import { resolve } from "node:path"
import { theme as a } from "../src/themes/test-shop-a"
import { theme as b } from "../src/themes/test-shop-b"
const evidence = resolve(__dirname, "../../docs/verification/task-07")
const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`
for (const [letter, theme, other, origin] of [
  ["a", a, b, process.env.SHOP_A_URL || "http://localhost:8000"],
  ["b", b, a, process.env.SHOP_B_URL || "http://localhost:8001"],
] as const)
  test(`Shop ${letter.toUpperCase()} theme, links, SEO and manual checkout`, async ({
    page,
  }) => {
    const errors: string[] = [],
      gatewayRequests: string[] = []
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`))
    page.on("request", (request) => {
      if (/stripe|adyen/i.test(request.url()))
        gatewayRequests.push(request.url())
    })
    const clean = async () => {
      await expect(page.locator("body")).not.toContainText(
        /medusa store|powered by/i
      )
    }
    try {
      await page.goto(`${origin}/us`)
      await expect(page.getByTestId("nav-store-link")).toContainText(
        theme.storeName
      )
      await expect(
        page
          .getByTestId("nav-store-link")
          .getByRole("img", { name: theme.logo.alt })
      ).toHaveAttribute("src", theme.logo.path)
      await expect(page.locator("body")).not.toContainText(other.storeName)
      await expect(page.getByRole("img", { name: other.logo.alt })).toHaveCount(0)
      const vars = await page.evaluate(() => {
        const s = getComputedStyle(document.documentElement)
        return [
          "--myfy-primary",
          "--myfy-bg",
          "--myfy-fg",
          "--myfy-font-heading",
        ].map((k) => s.getPropertyValue(k).trim())
      })
      expect(vars).toEqual([
        theme.colors.primary,
        theme.colors.background,
        theme.colors.foreground,
        theme.font.heading,
      ])
      expect(theme.colors.primary).not.toBe(other.colors.primary)
      expect(theme.colors.background).not.toBe(other.colors.background)
      expect(theme.colors.foreground).not.toBe(other.colors.foreground)
      expect(theme.font.heading).not.toBe(other.font.heading)
      await expect(page.locator("header")).toHaveCSS(
        "background-color",
        rgb(theme.colors.background)
      )
      await clean()
      await page.screenshot({
        path: `${evidence}/shop-${letter}-home.png`,
        fullPage: true,
      })
      const links = await page
        .locator("header a, footer a")
        .evaluateAll((nodes) =>
          Array.from(
            new Set(nodes.map((n) => n.getAttribute("href")!).filter(Boolean))
          )
        )
      for (const href of links) {
        const response = await page.request.get(new URL(href, origin).href)
        expect(response.status(), href).toBe(200)
      }
      await page.goto(`${origin}/us/collections/test-seo-shared`)
      await expect(page).toHaveTitle(new RegExp(theme.seoSiteName))
      await expect(
        page.locator('meta[property="og:site_name"]')
      ).toHaveAttribute("content", theme.seoSiteName)
      await page.goto(`${origin}/us/products/test-shared`)
      await expect(page).toHaveTitle(new RegExp(theme.seoSiteName))
      await expect(
        page.locator('meta[property="og:site_name"]')
      ).toHaveAttribute("content", theme.seoSiteName)
      await clean()
      await page
        .getByTestId("option-button")
        .filter({ hasText: /^TEST Large$/ })
        .click()
      await expect(page.getByTestId("add-product-button")).toHaveCSS(
        "background-color",
        rgb(theme.colors.primary)
      )
      await page.screenshot({
        path: `${evidence}/shop-${letter}-product.png`,
        fullPage: true,
      })
      await page.getByTestId("add-product-button").click()
      await expect(page.getByTestId("add-product-button")).toBeEnabled()
      await page.goto(`${origin}/us/cart`)
      await expect(page.getByTestId("cart-total")).toHaveAttribute(
        "data-value",
        "25"
      )
      await clean()
      await page.getByRole("link", { name: /go to checkout/i }).click()
      await expect(page.getByTestId("checkout-container")).toBeVisible()
      await clean()
      if (letter === "a") {
        const fields = {
          "shipping-first-name-input": "TEST",
          "shipping-last-name-input": "Theme",
          "shipping-address-input": "123 Test Street",
          "shipping-postal-code-input": "10001",
          "shipping-city-input": "New York",
          "shipping-province-input": "NY",
          "shipping-email-input": "test-theme@example.com",
          "shipping-phone-input": "2025550100",
        }
        for (const [id, value] of Object.entries(fields))
          await page.getByTestId(id).fill(value)
        await page.getByTestId("shipping-country-select").selectOption("us")
        await page.getByTestId("submit-address-button").click()
        await page
          .getByTestId("delivery-option-radio")
          .filter({ hasText: "TEST US flat rate" })
          .click()
        await page.getByTestId("submit-delivery-option-button").click()
        await page
          .getByRole("radio", { name: /TEST \/ Manual Payment/i })
          .click()
        await page.getByTestId("submit-payment-button").click()
        await expect(page.getByTestId("submit-order-button")).toBeEnabled()
        await expect(page.getByTestId("payment-method-summary")).toContainText(
          "TEST / Manual Payment"
        )
        await clean()
        await page.screenshot({
          path: `${evidence}/shop-a-checkout.png`,
          fullPage: true,
        })
      }
      expect(gatewayRequests).toEqual([])
      expect(errors.filter((e) => /stripe|adyen/i.test(e))).toEqual([])
    } finally {
      console.log(
        `Shop ${letter.toUpperCase()} ALL console/page errors: ${JSON.stringify(
          errors
        )}`
      )
    }
  })
