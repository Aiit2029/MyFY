/* Real headless Chrome, real admin assets; intercepted mock APIs, NO live server.
 * Optional existing runtimes only:
 *   PLAYWRIGHT_CORE_PATH=<absolute existing package path> CHROME_PATH=<chrome exe>
 *   node tests/ui/import-admin.browser.mjs
 * No installs, no business database, no external image requests.
 */
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
if (!process.env.PLAYWRIGHT_CORE_PATH || !process.env.CHROME_PATH) {
  console.log("SKIP: set PLAYWRIGHT_CORE_PATH and CHROME_PATH to existing installations.");
  process.exit(0);
}
const { chromium } = require(process.env.PLAYWRIGHT_CORE_PATH);
const root = new URL("../../app/static/import-admin/", import.meta.url);
const html = (await readFile(new URL("index.html", root), "utf8")).replace("__IMPORT_ADMIN_CONFIG__", "{&quot;apiPrefix&quot;:&quot;/custom-api/v2&quot;}");
const js = await readFile(new URL("admin.js", root), "utf8");
const css = await readFile(new URL("admin.css", root), "utf8");
const origin = "http://myfy-ui.test";
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'";
const malicious = '<img src="https://external.invalid/steal" onerror="window.injected=true">';
const tokenValue = "synthetic-memory-only-token";
const digest = "a".repeat(64);
const records = [];
const blocked = [];
const pageErrors = [];
const controls = {
  holdPreview: null, holdImage: null, holdCommit: null, holdLogin: null,
  imageEnabled: false, imageComplete: false, unauthorized: false, logoutError: false,
  invalidPlan: false, commitFailure: false, imageFailure: false,
  missingPolicy: false, hardPolicy: false, legacyReplay: false,
};
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; };
const policy = () => ({version: 1, publication_blocked: true, review_required: true,
  hard_blocks: [], staged_warnings: [{category: 'source_currency_unverifiable', count: 205}],
  accepted_fields: {title: 205}, review_fields: {source_currency_unverifiable: 205},
  policy_decisions: [{category: 'title', decision: 'auto_accept', count: 205},
                    {category: 'source_currency_unverifiable', decision: 'staged_review', count: 205}]});
const plan = () => ({
  policy: policy(),
  row_count: 205, digest, confirmation_digest: digest, source_store: "synthetic-store",
  currency: "USD", source_format: "shopify", target_status: 0, can_commit: true, already_imported: false,
  errors: [], conflicts: [], limitations: ["仅创建草稿", "图片不下载"],
  warnings: Array.from({ length: 110 }, (_, index) => ({ row: index + 2, field: index ? "Title" : "@SUM(A1)", message: index ? `警告 ${index}` : " \t=HYPERLINK(\"https://external.invalid\")" })),
  products: Array.from({ length: 205 }, (_, index) => ({ handle: `item-${index}`, title: index ? `商品 ${index}` : malicious, variants: [{ sku: `sku-${index}`, price: "5.00" }], images: [{ src: "https://external.invalid/image.png", position: 1, variant_position: null }] })),
});
const count = (suffix) => records.filter((record) => record.url.endsWith(suffix) || record.url.includes(suffix + "?")).length;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ["--disable-background-networking"] });
let context;
try {
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block", acceptDownloads: true });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) { blocked.push(request.url()); await route.abort(); return; }
    const path = url.pathname;
    if (path === "/admin/import") { await route.fulfill({ contentType: "text/html", body: html, headers: { "Content-Security-Policy": csp } }); return; }
    if (path === "/admin/import/assets/admin.js") { await route.fulfill({ contentType: "text/javascript", body: js }); return; }
    if (path === "/admin/import/assets/admin.css") { await route.fulfill({ contentType: "text/css", body: css }); return; }
    assert.equal(request.method(), "POST");
    assert.ok(path.startsWith("/custom-api/v2/"), "injected API prefix must be used");
    const entry = { url: request.url(), path, headers: request.headers(), body: request.postData() };
    records.push(entry);
    const respond = async (data, status = 200) => route.fulfill({ contentType: "application/json", status, body: JSON.stringify(status === 200 ? { code: 200, data, message: "success" } : { detail: "synthetic rejected" }) });
    if (path.endsWith("/account/login")) {
      if (controls.holdLogin) await controls.holdLogin.promise;
      const body = JSON.parse(entry.body);
      assert.equal(body.username, "tester");
      assert.equal(body["pass" + "word"], "synthetic-passphrase");
      await respond({ access_token: tokenValue, username: "tester" }); return;
    }
    assert.equal(entry.headers["access-token"], tokenValue, "credential must use header only");
    assert.ok(!entry.url.includes(tokenValue));
    if (path.endsWith("/account/logout")) { await respond({ logged_out: true }, controls.logoutError ? 503 : 200); return; }
    if (controls.unauthorized) { await respond({}, 401); return; }
    assert.equal(url.searchParams.get("shop_id"), "1");
    if (path.endsWith("/shopify/preview")) {
      assert.match(entry.headers["content-type"], /^multipart\/form-data; boundary=/);
      for (const field of ["source_store", "source_format", "currency", "file"]) assert.ok(entry.body.includes(`name="${field}"`));
      assert.ok(entry.body.includes("synthetic-store"));
      assert.ok(entry.body.includes("shopify"));
      assert.ok(entry.body.includes("USD"));
      if (controls.holdPreview) await controls.holdPreview.promise;
      const data = plan();
      if (controls.missingPolicy) delete data.policy;
      if (controls.hardPolicy) data.policy.hard_blocks = [{category: 'duplicate_identity', count: 1}];
      if (controls.legacyReplay) {
        data.already_imported = true; data.can_commit = false;
        data.replay_blocked_reason = '历史回执缺少版本化导入策略；禁止自动重导';
      }
      if (controls.invalidPlan) { data.errors = [{ row: 2, field: "Title", message: malicious }]; data.conflicts = [{ reason: "SKU conflict" }]; data.can_commit = false; }
      await respond(data); return;
    }
    if (path.endsWith("/shopify/commit")) {
      assert.ok(entry.body.includes('name="confirmation_digest"\r\n\r\n' + digest));
      assert.ok(entry.body.includes('name="accept_warnings"\r\n\r\ntrue'));
      assert.ok(entry.body.includes("synthetic.csv"));
      assert.ok(entry.body.includes("Handle,Title,Variant Price"));
      if (controls.holdCommit) await controls.holdCommit.promise;
      if (controls.commitFailure) { await respond({}, 503); return; }
      await respond({ policy: policy(), created_products: 205, created_variants: 205, images_downloaded: 0, replayed: false, products: Array.from({ length: 205 }, (_, index) => ({ handle: `item-${index}`, product_id: index + 10, variants: 1, status: 0 })) }); return;
    }
    if (path.endsWith("/images/preview")) {
      assert.deepEqual(JSON.parse(entry.body), { product_id: 10 });
      if (controls.holdImage) await controls.holdImage.promise;
      await respond({ product_id: 10, enabled: controls.imageEnabled, already_migrated: controls.imageComplete, confirmation_digest: digest,
        remaining_images: controls.imageComplete ? 0 : 12, total_images: 12, limit: 8, warnings: [malicious],
        images: controls.imageComplete ? [] : Array.from({ length: 8 }, (_, index) => ({ index, url: `https://external.invalid/${index}.png`, position: index + 1, variant_position: null })) }); return;
    }
    if (path.endsWith("/images/commit")) {
      assert.deepEqual(JSON.parse(entry.body), { product_id: 10, confirmation_digest: digest, confirm_download: true });
      if (controls.imageFailure) { await respond({}, 503); return; }
      await respond({ product_id: 10, migrated_images: 8, replayed: false, media_ids: [1, 2, 3, 4, 5, 6, 7, 8] }); return;
    }
    throw new Error(`unexpected mock API route ${path}`);
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(origin + "/admin/import");
  await page.waitForLoadState("networkidle");
  const visible = async (id) => page.locator("#" + id).isVisible();
  const enabled = async (id) => page.locator("#" + id).isEnabled();
  const expectText = async (id, pattern) => { await page.waitForFunction(({ id, source }) => new RegExp(source).test(document.getElementById(id).textContent), { id, source: pattern.source }); };
  const login = async () => {
    await page.locator("#username").fill("tester");
    await page.locator("#passphrase").fill("synthetic-passphrase");
    await page.locator("#login").click();
    await expectText("session-state", /已连接/);
  };
  const preview = async () => {
    await page.locator("#preview").click();
    await page.locator("#preview-section").waitFor({ state: "visible" });
    await page.waitForFunction(() => !document.getElementById("preview").disabled);
  };
  assert.equal(await enabled("preview"), false);
  assert.equal(await enabled("open-commit"), false);
  await login();
  assert.equal(await page.locator("#passphrase").inputValue(), "");
  await page.locator("#shop-id").fill("1");
  await page.locator("#currency").fill("USD");
  await page.locator("#source-store").fill("synthetic-store");
  await page.locator("#csv-file").setInputFiles({ name: "synthetic.csv", mimeType: "text/csv", buffer: Buffer.from("Handle,Title,Variant Price\nitem,Title,5.00\n") });
  await preview();
  assert.equal(count("/shopify/commit"), 0);
  assert.equal(await page.locator("#products-view tbody tr").count(), 100);
  assert.equal(await page.locator("#diagnostics-view tbody tr").count(), 100);
  assert.ok((await page.locator("#products-view").textContent()).includes(malicious));
  assert.equal(await page.locator("img").count(), 0);
  assert.equal(await page.evaluate(() => window.injected), undefined);
  await page.locator("#products-view").getByRole("button", { name: "下一页" }).click();
  assert.equal(await page.locator("#products-view tbody tr").count(), 100);
  await page.locator("#products-view").getByRole("button", { name: "下一页" }).click();
  assert.equal(await page.locator("#products-view tbody tr").count(), 5);
  assert.equal(await enabled("open-commit"), false);
  if (process.env.UI_SCREENSHOT_DIR) {
    assert.ok(path.isAbsolute(process.env.UI_SCREENSHOT_DIR), "explicit screenshot directory must be absolute");
    await mkdir(process.env.UI_SCREENSHOT_DIR, { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(process.env.UI_SCREENSHOT_DIR, "import-admin-desktop.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(process.env.UI_SCREENSHOT_DIR, "import-admin-mobile.png") });
    await page.setViewportSize({ width: 1440, height: 1000 });
    console.log(`SCREENSHOTS (mock-backed API): ${process.env.UI_SCREENSHOT_DIR}`);
  }
  const readDownload = async (button) => {
    const pending = page.waitForEvent("download");
    await page.locator("#" + button).click();
    const download = await pending;
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
  };
  const fullJSON = JSON.parse(await readDownload("download-json"));
  assert.equal(fullJSON.products.length, 205);
  assert.equal(fullJSON.warnings.length, 110);
  const diagnostics = await readDownload("download-csv");
  assert.ok(diagnostics.includes('"\'@SUM(A1)"'));
  assert.ok(diagnostics.includes('"\' \t=HYPERLINK('));
  assert.ok(diagnostics.includes("警告 109"));
  await page.locator("#accept-warnings").check();
  assert.equal(await enabled("open-commit"), true);
  await page.locator("#open-commit").click();
  assert.equal(await enabled("confirm-action"), false);
  assert.equal(count("/shopify/commit"), 0);
  await page.locator("#confirm-cancel").click();
  assert.equal(count("/shopify/commit"), 0);

  // Every source input and credential change invalidates the prior preview.
  for (const id of ["shop-id", "currency", "source-store", "source-format", "csv-file", "username", "passphrase"]) {
    await page.locator("#" + id).dispatchEvent("input");
    assert.equal(await visible("preview-section"), false, `${id} must invalidate preview`);
    assert.equal(await enabled("open-commit"), false);
    await preview();
  }
  controls.holdPreview = deferred();
  await page.locator("#preview").click();
  await page.waitForFunction(() => document.getElementById("preview").disabled);
  await page.locator("#currency").dispatchEvent("input");
  controls.holdPreview.resolve();
  controls.holdPreview = null;
  await page.waitForFunction(() => !document.getElementById("preview").disabled);
  assert.equal(await visible("preview-section"), false, "stale preview must never return");
  await preview();
  await page.locator("#accept-warnings").check();
  await page.locator("#open-commit").click();
  await page.locator("#confirm-check").check();
  controls.holdCommit = deferred();
  await page.locator("#confirm-action").click();
  await page.locator("#confirm-action").dispatchEvent("click");
  assert.equal(await page.locator("#shop-id").isDisabled(), true, await page.locator("#message").textContent());
  assert.equal(await enabled("logout"), false);
  assert.equal(count("/shopify/commit"), 1, "double click must not duplicate write");
  controls.holdCommit.resolve();
  controls.holdCommit = null;
  await page.locator("#result-section").waitFor({ state: "visible" });
  assert.equal(await page.locator("#results-view tbody tr").count(), 100);
  assert.equal(await enabled("open-commit"), false);
  assert.equal(count("/images/preview"), 0);
  assert.equal(count("/images/commit"), 0);
  assert.equal(JSON.parse(await readDownload("download-json")).products.length, 205, "diagnostic download survives commit");
  await page.locator("#results-view").getByRole("button", { name: "选择此商品" }).first().click();
  assert.equal(await page.locator("#image-product-id").inputValue(), "10");
  assert.equal(await visible("result-section"), true);
  await page.locator("#image-preview").click();
  await expectText("image-state", /管理员/);
  assert.equal(await enabled("open-image-commit"), false);
  assert.equal(await page.locator("#image-list-view a").count(), 0);
  controls.imageEnabled = true;
  controls.holdImage = deferred();
  await page.locator("#image-preview").click();
  await page.waitForFunction(() => document.getElementById("image-preview").disabled);
  await page.locator("#image-product-id").dispatchEvent("input");
  controls.holdImage.resolve();
  controls.holdImage = null;
  await page.waitForFunction(() => !document.getElementById("image-preview").disabled);
  assert.equal(await visible("image-preview-section"), false);
  await page.locator("#image-preview").click();
  await expectText("image-state", /本批 8 个 URL/);
  assert.equal(await enabled("open-image-commit"), true);
  await page.locator("#open-image-commit").click();
  assert.equal(await enabled("confirm-action"), false);
  assert.ok((await page.locator("#confirm-description").textContent()).includes("第三方"));
  assert.equal(count("/images/commit"), 0);
  await page.locator("#confirm-check").check();
  await page.locator("#confirm-action").click();
  await expectText("image-result", /本批迁移完成/);
  assert.equal(count("/images/commit"), 1);
  assert.equal(count("/images/preview"), 3, "no automatic next preview");
  assert.equal(await enabled("open-image-commit"), false);
  const imageReport = JSON.parse(await readDownload("download-image-report"));
  assert.equal(imageReport.result.media_ids.length, 8);
  controls.imageComplete = true;
  await page.locator("#image-preview").click();
  await expectText("image-state", /已无待迁移/);
  assert.equal(await enabled("open-image-commit"), false);

  // Missing/malformed policies and legacy receipts cannot be bypassed by a clean can_commit flag.
  controls.missingPolicy = true;
  await page.locator("#preview").click();
  await expectText("message", /导入策略无效/);
  assert.equal(await enabled("open-commit"), false);
  controls.missingPolicy = false;
  controls.hardPolicy = true;
  await preview();
  await page.locator("#accept-warnings").check();
  assert.equal(await enabled("open-commit"), false);
  await expectText("policy-summary", /存在硬阻断/);
  controls.hardPolicy = false;
  controls.legacyReplay = true;
  await preview();
  await page.locator("#accept-warnings").check();
  assert.equal(await enabled("open-commit"), false);
  await expectText("preview-state", /历史回执缺少版本化/);
  controls.legacyReplay = false;
  // Negative preview and uncertain writes must fail closed, keeping diagnostics.
  controls.invalidPlan = true;
  await preview();
  await page.locator("#accept-warnings").check();
  assert.equal(await enabled("open-commit"), false);
  assert.equal(await page.locator("#diagnostics-view img").count(), 0);
  controls.invalidPlan = false;
  await preview();
  await page.locator("#accept-warnings").check();
  await page.locator("#open-commit").click();
  await page.locator("#confirm-check").check();
  // Even a programmatically delivered field change closes an open confirmation.
  await page.locator("#source-store").dispatchEvent("change");
  assert.equal(await page.locator("#confirm-dialog").isVisible(), false);
  await page.locator("#confirm-action").dispatchEvent("click");
  assert.equal(count("/shopify/commit"), 1);
  await preview();
  await page.locator("#accept-warnings").check();
  await page.locator("#open-commit").click();
  await page.locator("#confirm-check").check();
  controls.commitFailure = true;
  await page.locator("#confirm-action").click();
  await expectText("message", /可能已到达服务端/);
  assert.equal(await enabled("open-commit"), false);
  assert.equal(JSON.parse(await readDownload("download-json")).products.length, 205);
  controls.commitFailure = false;
  controls.imageComplete = false;
  controls.imageFailure = true;
  await page.locator("#image-preview").click();
  await expectText("image-state", /本批 8 个 URL/);
  await page.locator("#open-image-commit").click();
  await page.locator("#confirm-check").check();
  await page.locator("#confirm-action").click();
  await expectText("message", /可能已到达服务端/);
  assert.equal(await enabled("open-image-commit"), false);
  assert.equal(JSON.parse(await readDownload("download-image-report")).preview.images.length, 8);
  controls.imageFailure = false;

  assert.deepEqual(await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookie: document.cookie })), { local: [], session: [], cookie: "" });
  assert.equal(await page.locator("body").textContent().then((body) => body.includes(tokenValue)), false);
  // Responsive layout checks in the real engine, no screenshots required.
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `viewport overflow at ${width}`);
  }
  controls.logoutError = true;
  await page.locator("#logout").click();
  await expectText("message", /撤销未确认/);
  assert.equal(await enabled("preview"), false);
  assert.equal(await visible("result-section"), false);
  assert.equal(await visible("image-preview-section"), false);
  controls.logoutError = false;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator(".token-details summary").click();
  await page.locator("#token").fill(tokenValue);
  await page.locator("#use-token").click();
  assert.equal(await page.locator("#token").inputValue(), "");
  await preview();
  await page.locator("#token").fill("changed-token");
  assert.equal(await enabled("preview"), false);
  assert.equal(await visible("preview-section"), false);
  await page.locator("#token").fill(tokenValue);
  await page.locator("#use-token").click();
  controls.unauthorized = true;
  await page.locator("#preview").click();
  await expectText("session-state", /未登录/);
  assert.equal(await enabled("preview"), false);
  controls.unauthorized = false;

  // A login response arriving after form edits is revoked, not installed.
  controls.holdLogin = deferred();
  await page.locator("#username").fill("tester");
  await page.locator("#passphrase").fill("synthetic-passphrase");
  await page.locator("#login").click();
  await page.locator("#username").dispatchEvent("input");
  const revocationsBefore = count("/account/logout");
  controls.holdLogin.resolve();
  controls.holdLogin = null;
  await page.waitForFunction(() => !document.getElementById("login").disabled);
  assert.equal(count("/account/logout"), revocationsBefore + 1);
  assert.equal(await enabled("preview"), false);
  assert.equal(blocked.length, 0, `external requests attempted: ${blocked}`);
  assert.deepEqual(pageErrors, []);
  console.log("PASS: real Chrome UI interactions with route-fulfilled mock APIs; login/logout, prefix/header/multipart contracts, paginated full diagnostics, CSV formula escaping, stale response guards, all-field invalidation, double-submit prevention, two explicit confirmations, image batch controls, XSS safety, no token persistence, responsive widths 1440/1024/768/390/320. No business database or live server used.");
} finally {
  await context?.close();
  await browser.close();
}
