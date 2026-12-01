async function verifyAssistantInteraction(page, expect) {
  const panel = page.getByTestId("ai-assistant-panel")
  await expect.poll(async () => {
    if (await panel.isVisible()) return true
    const toggle = page.getByTestId("ai-assistant-toggle")
    if (await toggle.isVisible()) await toggle.click({ timeout: 1000 })
    return panel.isVisible()
  }, { timeout: 15000, intervals: [250, 500, 1000] }).toBe(true)
  await panel.getByRole("button", { name: "Close AI assistant", exact: true }).click()
  await expect(panel).toBeHidden()
  await expect(page.getByTestId("ai-assistant-toggle")).toBeVisible()
}

module.exports = { verifyAssistantInteraction }
