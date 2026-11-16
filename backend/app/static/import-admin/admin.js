/* Import workbench: no persistence, external media, automatic writes or dependencies. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const PAGE_SIZE = 100;
  const MAX_FILE_BYTES = 2 * 1024 * 1024;
  const state = {
    token: "", generation: 0, preview: null, previewReport: null, result: null, imagePlan: null, imageReport: null,
    imageResult: null, modal: null, busy: new Set(),
  };
  let apiPrefix;
  try {
    apiPrefix = JSON.parse(document.body.dataset.config).apiPrefix;
    if (typeof apiPrefix !== "string" || !/^(?:\/[A-Za-z0-9_-]+)*$/.test(apiPrefix)) throw new Error();
  } catch {
    $("message").textContent = "API 路径配置无效，请联系管理员；操作已停用。";
    return;
  }
  const fields = ["shop-id", "currency", "source-store", "source-format", "csv-file"];
  const sessionFields = ["username", "passphrase", "token"];
  const array = (value) => Array.isArray(value) ? value : [];
  const text = (value) => value == null ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);
  const digestOK = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  const policyLabels = {
    source_currency_unverifiable: "来源币种未核实：CSV 无法证明币种；不推断、不换汇",
    inventory_semantics: "来源库存仅作汇总暂存：仓库/地点及可售库存语义待核对",
    fulfillment_semantics: "履约规则待核对", tax_semantics: "税务规则待核对",
    shipping_semantics: "配送语义待核对", market_semantics: "市场与区域定价待核对",
    translation_semantics: "翻译及语言映射待核对", collection_semantics: "分类与合集映射待核对",
    plugin_semantics: "插件与元字段映射待核对", source_publication: "来源状态/发布信息不生效，始终创建草稿",
    external_images: "外部图片仅保留 URL 元数据，本次不加载、不下载、不创建图片",
    unsupported_fields: "未支持的字段待审，不静默启用", parser_warning_review: "其他解析警告待审",
    parser_errors: "解析错误，禁止导入", conflicts: "现有商品或 SKU 冲突，禁止导入",
    empty_import: "没有可导入商品", invalid_identity: "商品或变体标识无效",
    duplicate_identity: "商品或变体标识重复", invalid_parsed_result: "解析结果无效",
    invalid_policy_context: "策略上下文无效", unsupported_format: "不支持的来源格式",
    target_currency_mismatch: "声明币种与目标店铺不一致，禁止导入",
    title: "标题", body_html: "安全规范化描述", vendor: "品牌/供应商", tags: "标签",
    options: "规格选项", variant_dimensions: "变体规格", price: "原价格数值（币种仍待核实）",
    compare_at_price: "原划线价数值", cost_price: "原成本数值", sku: "SKU", barcode: "条码",
    meta_title: "SEO 标题", meta_description: "SEO 描述", gram: "克重数值", weight: "重量数值", weight_unit: "重量单位",
  };
  const decisionLabels = { hard_block: "硬阻断", staged_review: "暂存待审", auto_accept: "规范字段自动接受" };
  const validPolicy = (policy) => policy && Number.isSafeInteger(policy.version) && policy.version > 0 &&
    policy.publication_blocked === true && Array.isArray(policy.hard_blocks) &&
    Array.isArray(policy.policy_decisions) && Array.isArray(policy.staged_warnings) && typeof policy.review_required === "boolean";
  const positiveID = (value) => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
  const writing = () => state.busy.has("commit") || state.busy.has("imageCommit");
  const authBusy = () => state.busy.has("auth") || state.busy.has("logout");
  const current = (generation) => generation === state.generation;

  function notify(message, kind = "") {
    $("message").textContent = message;
    $("message").className = `notice ${kind}`;
  }
  function sessionLabel(label) { $("session-state").textContent = label; }
  function closeModal() {
    state.modal = null;
    $("confirm-check").checked = false;
    $("confirm-action").disabled = true;
    if ($("confirm-dialog").open) $("confirm-dialog").close();
  }
  function invalidate(message = "参数已更改，请重新预检后再确认。") {
    state.generation += 1;
    state.preview = null;
    state.previewReport = null;
    state.imagePlan = null;
    state.imageReport = null;
    state.result = null;
    state.imageResult = null;
    $("accept-warnings").checked = false;
    $("preview-section").hidden = true;
    $("result-section").hidden = true;
    $("image-preview-section").hidden = true;
    $("image-result").textContent = "";
    // Clear old rendered sensitive catalog data as well as disabling its actions.
    ["products-view", "diagnostics-view", "policy-summary", "policy-view", "result-policy-summary", "result-policy-view", "results-view", "image-list-view", "image-warnings-view", "digests", "counts"].forEach((id) => $(id).replaceChildren());
    closeModal();
    notify(message);
    sync();
  }
  function clearSession(message) {
    state.token = "";
    $("passphrase").value = "";
    $("token").value = "";
    sessionLabel("未登录");
    invalidate(message);
  }
  function snapshot() {
    return {
      shopID: $("shop-id").value,
      currency: $("currency").value,
      sourceStore: $("source-store").value,
      sourceFormat: $("source-format").value,
      file: $("csv-file").files[0] || null,
      token: state.token,
    };
  }
  function sameSnapshot(saved) {
    const now = snapshot();
    return saved && Object.keys(now).every((key) => now[key] === saved[key]);
  }
  function canCommit() {
    const plan = state.preview;
    return Boolean(plan && sameSnapshot(plan.snapshot) && plan.data.can_commit === true &&
      validPolicy(plan.data.policy) && !plan.data.policy.hard_blocks.length &&
      digestOK(plan.data.confirmation_digest) && !array(plan.data.errors).length &&
      !array(plan.data.conflicts).length && array(plan.data.products).length &&
      $("accept-warnings").checked && !writing() && !authBusy() && !state.busy.has("preview"));
  }
  function imageCurrent(plan) {
    return plan && plan.generation === state.generation && plan.productID === $("image-product-id").value &&
      plan.shopID === $("shop-id").value && plan.token === state.token;
  }
  function canDownload() {
    const plan = state.imagePlan;
    return Boolean(imageCurrent(plan) && plan.data.enabled === true && plan.data.already_migrated !== true &&
      digestOK(plan.data.confirmation_digest) && array(plan.data.images).length &&
      !writing() && !authBusy() && !state.busy.has("imagePreview"));
  }
  function sync() {
    const locked = writing();
    $("source-fields").disabled = locked;
    sessionFields.forEach((id) => { $(id).disabled = locked || state.busy.has("logout"); });
    $("image-product-id").disabled = locked;
    $("login").disabled = locked || authBusy();
    $("use-token").disabled = locked || authBusy();
    $("logout").disabled = !state.token || locked || authBusy();
    $("preview").disabled = !state.token || locked || authBusy() || state.busy.has("preview");
    $("image-preview").disabled = !state.token || locked || authBusy() || state.busy.has("imagePreview");
    $("open-commit").disabled = !canCommit();
    $("open-image-commit").disabled = !canDownload();
    $("accept-warnings").disabled = locked || !state.preview;
    const file = $("csv-file").files[0];
    $("file-state").textContent = file ? `${file.name}（${(file.size / 1024).toFixed(1)} KiB）` : "尚未选择文件";
  }
  function start(name) {
    if (state.busy.has(name)) return false;
    state.busy.add(name);
    sync();
    return true;
  }
  function finish(name) { state.busy.delete(name); sync(); }
  function apiURL(path, shopID) {
    const url = new URL(`${apiPrefix}${path}`, window.location.origin);
    if (url.origin !== window.location.origin) throw new Error("禁止跨域 API 请求");
    if (shopID !== undefined) url.searchParams.set("shop_id", shopID);
    return url.href;
  }
  async function request(path, { token = state.token, body, shopID, json = false } = {}) {
    const headers = { Accept: "application/json" };
    if (token) headers["access-token"] = token;
    if (json) headers["Content-Type"] = "application/json";
    const response = await fetch(apiURL(path, shopID), {
      method: "POST", headers, body: json ? JSON.stringify(body) : body,
      credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
    });
    let payload;
    try { payload = await response.json(); } catch { throw new Error(`服务端未返回 JSON（HTTP ${response.status}）`); }
    if (!response.ok || payload.code !== 200) {
      const error = new Error(text(payload.detail ?? payload.message ?? `HTTP ${response.status}`));
      error.status = response.status;
      throw error;
    }
    if (!payload.data || typeof payload.data !== "object") throw new Error("服务端响应缺少 data，请联系管理员。");
    return payload.data;
  }
  function failure(error, generation, mutation = false) {
    if (!current(generation)) return;
    if (error.status === 401) clearSession("凭证已失效，请重新登录并重新预检。");
    const caution = mutation ? " 请求可能已到达服务端；请重新预检核对回执，勿盲目重试。" : " 请检查参数后重新预检。";
    notify(`${error.message || "请求失败"}${caution}`, "error");
  }
  function multipart(saved, extras = {}) {
    const body = new FormData();
    body.append("file", saved.file);
    body.append("currency", saved.currency);
    body.append("source_store", saved.sourceStore);
    body.append("source_format", saved.sourceFormat);
    for (const [name, value] of Object.entries(extras)) body.append(name, value);
    return body;
  }
  function element(tag, value, className) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = text(value);
    if (className) node.className = className;
    return node;
  }
  function tableView(containerID, title, rows, columns) {
    const container = $(containerID);
    container.replaceChildren();
    const block = element("div", undefined, "table-block");
    block.append(element("h3", `${title}（${rows.length}）`));
    container.append(block);
    if (!rows.length) { block.append(element("p", "无记录", "empty")); return; }
    const scroll = element("div", undefined, "table-scroll");
    scroll.tabIndex = 0;
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", title);
    const table = element("table");
    const head = element("thead");
    const tr = element("tr");
    columns.forEach(([label]) => { const th = element("th", label); th.scope = "col"; tr.append(th); });
    head.append(tr);
    const body = element("tbody");
    table.append(head, body);
    scroll.append(table);
    block.append(scroll);
    const pager = element("div", undefined, "pager");
    const previous = element("button", "上一页", "secondary");
    const next = element("button", "下一页", "secondary");
    previous.type = next.type = "button";
    const status = element("span");
    status.setAttribute("aria-live", "polite");
    pager.append(previous, status, next);
    block.append(pager);
    let page = 0;
    function render() {
      body.replaceChildren();
      rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).forEach((row) => {
        const record = element("tr");
        columns.forEach(([, get]) => {
          const td = element("td");
          const value = get(row);
          if (value && value.nodeType) td.append(value); else td.textContent = text(value);
          record.append(td);
        });
        body.append(record);
      });
      previous.disabled = page === 0;
      next.disabled = (page + 1) * PAGE_SIZE >= rows.length;
      status.textContent = `第 ${page + 1} / ${Math.ceil(rows.length / PAGE_SIZE)} 页，本页最多 ${PAGE_SIZE} 项`;
    }
    previous.addEventListener("click", () => { if (page > 0) { page -= 1; render(); } });
    next.addEventListener("click", () => { if ((page + 1) * PAGE_SIZE < rows.length) { page += 1; render(); } });
    render();
  }
  function diagnosticRows(data) {
    return [
      ...array(data.errors).map((issue) => ({ severity: "错误", ...issue })),
      ...array(data.warnings).map((issue) => typeof issue === "string" ? { severity: "警告", message: issue } : { ...issue, severity: "警告" }),
      ...array(data.conflicts).map((issue) => ({ ...issue, severity: "冲突", message: text(issue) })),
      ...array(data.limitations).map((issue) => ({ severity: "限制", message: text(issue) })),
    ];
  }
  function showPolicy(policy, prefix = "") {
    const summary = $(`${prefix}policy-summary`);
    if (!validPolicy(policy)) {
      summary.textContent = "缺少有效导入策略；不能确认导入，请重新预检。";
      $(`${prefix}policy-view`).replaceChildren();
      return;
    }
    const reviewCount = policy.staged_warnings.length;
    summary.textContent = `导入策略 v${policy.version} · ${policy.hard_blocks.length ? "存在硬阻断，不能导入" : "仅允许草稿暂存"} · ${reviewCount} 类待审事项。发布始终阻断；确认待审事项不代表核实来源币种、可售库存、发布权限或图片下载授权。`;
    tableView(`${prefix}policy-view`, "策略决策（计数为观察项，不是商品数）", policy.policy_decisions, [
      ["决策", (row) => decisionLabels[row.decision] || text(row.decision)],
      ["字段 / 事项", (row) => policyLabels[row.category] || text(row.category)],
      ["观察项数", (row) => row.count],
    ]);
  }
  function showPreview(data) {
    $("preview-section").hidden = false;
    showPolicy(data.policy);
    const products = array(data.products);
    const variants = products.reduce((sum, row) => sum + array(row.variants).length, 0);
    const counts = [["CSV 数据行", data.row_count], ["商品", products.length], ["变体", variants], ["错误 / 冲突", array(data.errors).length + array(data.conflicts).length], ["警告", array(data.warnings).length]];
    $("counts").replaceChildren();
    counts.forEach(([label, count]) => { const group = element("div"); group.append(element("dt", label), element("dd", count)); $("counts").append(group); });
    $("preview-state").textContent = data.replay_blocked_reason ? text(data.replay_blocked_reason) : data.already_imported ? "此文件已有导入记录；确认后服务端会返回已有回执，不重复创建。" : data.can_commit ? "预检已完成。请核对全部警告、策略及商品内容，再确认草稿暂存。" : "预检未通过。请修正错误或冲突后重新上传；不会写入商品。";
    $("digests").textContent = `文件 SHA-256：${text(data.digest)}\n确认摘要：${text(data.confirmation_digest)}`;
    tableView("products-view", "商品预览", products, [
      ["来源 Handle", (row) => row.handle], ["商品标题", (row) => row.title],
      ["变体", (row) => array(row.variants).length], ["图片元数据", (row) => array(row.images).length],
      ["内容核对", (row) => { const details = element("details"); details.append(element("summary", "查看字段与图片 URL（文字）")); const raw = JSON.stringify(row, null, 2); details.append(element("pre", raw.slice(0, 10000) + (raw.length > 10000 ? "\n…此处截断，请下载完整 JSON 核对。" : ""))); return details; }],
    ]);
    tableView("diagnostics-view", "错误、警告与限制", diagnosticRows(data), [
      ["类型", (row) => row.severity], ["CSV 行", (row) => row.row], ["字段", (row) => row.field], ["说明", (row) => row.message],
    ]);
  }
  function showResult(data) {
    $("result-section").hidden = false;
    showPolicy(data.policy, "result-");
    $("result-summary").textContent = `${data.replayed ? "已返回历史回执（未重复创建）" : "导入已完成"}：${text(data.created_products)} 个草稿商品，${text(data.created_variants)} 个变体。图片下载 ${text(data.images_downloaded)} 张。`;
    tableView("results-view", "商品 ID 回执", array(data.products), [
      ["来源 Handle", (row) => row.handle], ["商品 ID", (row) => row.product_id], ["变体", (row) => row.variants], ["状态", () => "草稿"],
      ["图片操作", (row) => { const button = element("button", "选择此商品", "secondary"); button.type = "button"; button.disabled = !positiveID(row.product_id); button.addEventListener("click", () => { if (writing()) return; $("image-product-id").value = String(row.product_id); invalidateImage(); $("image-product-id").focus(); notify("已选择商品。请先点击“预检图片清单”，不会自动下载。"); }); return button; }],
    ]);
  }
  function showImagePlan(data) {
    $("image-preview-section").hidden = false;
    const images = array(data.images);
    const uniqueURLs = new Set(images.map((image) => image.url)).size;
    const progress = `本批 ${uniqueURLs} 个 URL（${images.length} 条图片关联）；待迁移 ${text(data.remaining_images)} 个 / 总计 ${text(data.total_images)} 个 URL；服务端批次上限 ${text(data.limit)} 个 URL。`;
    $("image-state").textContent = !data.enabled ? "图片迁移尚未启用。请管理员完成安全下载配置后再预检。" : data.already_migrated ? "此商品已无待迁移图片，无需下载。" : `${progress} 请核对下表；完成后如需下一批，必须再次手动预检并确认。`;
    $("image-state").className = `notice ${!data.enabled ? "warning" : ""}`;
    tableView("image-list-view", "本批图片 URL（仅文字）", images, [["序号", (row) => row.index], ["图片地址", (row) => row.url], ["商品排序", (row) => row.position], ["变体位置", (row) => row.variant_position]]);
    tableView("image-warnings-view", "图片迁移警告", array(data.warnings), [["说明", (row) => text(row)]]);
  }
  function invalidateImage() {
    // All input changes invalidate the CSV confirmation too, even image selection.
    state.generation += 1;
    state.preview = null;
    state.previewReport = null;
    state.imagePlan = null;
    state.imageReport = null;
    state.imageResult = null;
    $("preview-section").hidden = true;
    $("accept-warnings").checked = false;
    $("image-preview-section").hidden = true;
    $("image-result").textContent = "";
    closeModal();
    sync();
  }
  function download(name, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = element("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function jsonDownload(name, data) { download(name, JSON.stringify(data, null, 2), "application/json;charset=utf-8"); }
  function csvCell(value) {
    let content = value == null ? "" : text(value);
    // Quote every cell and neutralize spreadsheet formula prefixes, including
    // leading whitespace/BOM and control characters that spreadsheet apps skip.
    if (/^[\s\uFEFF]*[=+\-@]/.test(content) || /^[\t\r\n]/.test(content)) content = "'" + content;
    return `"${content.replace(/"/g, '""')}"`;
  }
  function openConfirmation(kind) {
    if ((kind === "csv" && !canCommit()) || (kind === "images" && !canDownload())) return;
    const csv = kind === "csv";
    const plan = csv ? state.preview : state.imagePlan;
    state.modal = { kind, plan, generation: state.generation };
    $("confirm-title").textContent = csv ? "确认创建草稿商品" : "确认从第三方下载本批图片";
    $("confirm-description").textContent = csv ? "本次仅草稿暂存，不覆盖、不上架、不下载图片。CSV 来源币种无法核实，不推断或换汇；来源库存仅作汇总暂存，履约/税务等语义仍待审。确认只授权本次草稿写入，不解除发布阻断。" : "确认后服务端将联系清单中的第三方图片站点并下载文件。此操作与 CSV 导入分离，不会自动处理下一批或其他商品。";
    $("confirm-summary").textContent = csv ? `店铺 ID：${plan.snapshot.shopID}\n来源：${plan.snapshot.sourceStore}\n声明币种（未核实）：${plan.snapshot.currency}\n策略版本：${plan.data.policy.version}\n待审类别：${plan.data.policy.staged_warnings.length}\n格式：${plan.snapshot.sourceFormat}\n文件：${plan.snapshot.file.name}\n商品数：${array(plan.data.products).length}\n警告数：${array(plan.data.warnings).length}` : `店铺 ID：${plan.shopID}\n商品 ID：${plan.productID}\n本批 URL：${new Set(array(plan.data.images).map((image) => image.url)).size}\n图片关联：${array(plan.data.images).length}\n待迁移 URL：${text(plan.data.remaining_images)}\n确认摘要：${plan.data.confirmation_digest}`;
    $("confirm-check-label").textContent = csv ? "我确认目标与预检内容无误，执行本次草稿导入" : "我已核对 URL 并明确同意联系第三方，下载本批图片";
    $("confirm-check").checked = false;
    $("confirm-action").disabled = true;
    $("confirm-action").textContent = csv ? "确认导入草稿" : "确认下载本批";
    $("confirm-dialog").showModal();
    $("confirm-cancel").focus();
  }

  $("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (writing() || authBusy() || !$("login-form").reportValidity()) return;
    const username = $("username").value;
    const passphrase = $("passphrase").value;
    clearSession("正在验证账号…");
    const generation = state.generation;
    start("auth");
    try {
      const data = await request("/account/login", { token: "", body: { username, ["pass" + "word"]: passphrase }, json: true });
      if (!current(generation)) {
        // An edited login form must not install a stale server-issued session.
        if (typeof data.access_token === "string") await request("/account/logout", { token: data.access_token });
        return;
      }
      if (typeof data.access_token !== "string" || !data.access_token) throw new Error("登录响应缺少访问令牌。");
      state.token = data.access_token;
      sessionLabel(`已连接：${text(data.username || username)}`);
      notify("账号已连接。请确认目标店铺、来源和文件后预检。", "success");
    } catch (error) { failure(error, generation); }
    finally { $("passphrase").value = ""; finish("auth"); }
  });
  $("use-token").addEventListener("click", () => {
    if (writing() || authBusy()) return;
    const token = $("token").value.trim();
    if (!token) { notify("请先粘贴访问令牌。", "error"); return; }
    clearSession("已设置临时凭证，API 请求时将验证权限。");
    state.token = token;
    sessionLabel("临时凭证（待 API 验证）");
    sync();
  });
  $("logout").addEventListener("click", async () => {
    if (writing() || authBusy() || !state.token) return;
    const token = state.token;
    clearSession("已清除页面凭证，正在请求服务端撤销…");
    const generation = state.generation;
    start("logout");
    try { await request("/account/logout", { token }); if (current(generation)) notify("已退出：页面凭证已清除，服务端已确认撤销。", "success"); }
    catch { if (current(generation)) notify("页面凭证已清除，但服务端撤销未确认。请联系管理员撤销会话。", "warning"); }
    finally { finish("logout"); }
  });
  fields.forEach((id) => {
    const changed = () => invalidate();
    $(id).addEventListener("input", changed);
    $(id).addEventListener("change", changed);
  });
  ["username", "passphrase"].forEach((id) => {
    const changed = () => invalidate("账号输入已更改，请重新预检。");
    $(id).addEventListener("input", changed);
    $(id).addEventListener("change", changed);
  });
  const tokenChanged = () => { state.token = ""; sessionLabel("未登录"); invalidate("令牌输入已更改，请点击使用令牌，再重新预检。"); };
  $("token").addEventListener("input", tokenChanged);
  $("token").addEventListener("change", tokenChanged);
  $("image-product-id").addEventListener("input", invalidateImage);
  $("image-product-id").addEventListener("change", invalidateImage);
  $("accept-warnings").addEventListener("change", () => { closeModal(); sync(); });

  $("import-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!state.token || writing() || authBusy() || state.busy.has("preview")) return;
    if (!$("import-form").reportValidity()) return;
    const saved = snapshot();
    if (!positiveID(saved.shopID) || !saved.file || saved.file.size > MAX_FILE_BYTES) { notify("请填写有效店铺 ID，选择不超过 2 MiB 的 CSV。", "error"); return; }
    invalidate("正在预检 CSV，仅解析和检查，不写入商品、不下载图片…");
    const generation = state.generation;
    start("preview");
    try {
      const data = await request("/product/import/shopify/preview", { body: multipart(saved), token: saved.token, shopID: saved.shopID });
      if (!current(generation) || !sameSnapshot(saved)) return;
      if (!Array.isArray(data.products) || !Array.isArray(data.errors) || !Array.isArray(data.warnings) || !validPolicy(data.policy)) throw new Error("预检响应或导入策略无效；请重新预检。");
      state.preview = { data, snapshot: saved };
      state.previewReport = data;
      showPreview(data);
      notify(data.can_commit ? "预检完成。请检查所有页和诊断，再勾选确认。" : "发现错误或冲突，提交已禁用。请下载诊断修正。", data.can_commit ? "success" : "warning");
    } catch (error) { failure(error, generation); }
    finally { finish("preview"); }
  });
  $("image-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!state.token || writing() || authBusy() || state.busy.has("imagePreview") || !$("image-form").reportValidity()) return;
    const productID = $("image-product-id").value;
    const shopID = $("shop-id").value;
    if (!positiveID(shopID) || !positiveID(productID)) { notify("请填写有效的目标店铺 ID 与商品 ID。", "error"); return; }
    invalidateImage();
    const generation = state.generation;
    const token = state.token;
    start("imagePreview");
    notify("正在预检图片元数据，不解析 DNS、不下载图片…");
    try {
      const data = await request("/product/import/images/preview", { body: { product_id: Number(productID) }, shopID, token, json: true });
      if (!current(generation)) return;
      if (data.product_id !== Number(productID) || !Array.isArray(data.images) || !Array.isArray(data.warnings)) throw new Error("图片预检响应格式无效。");
      state.imagePlan = { data, productID, shopID, token, generation };
      state.imageReport = data;
      showImagePlan(data);
      notify("图片清单已返回，尚未联系图片站点。", "success");
    } catch (error) { failure(error, generation); }
    finally { finish("imagePreview"); }
  });
  $("open-commit").addEventListener("click", () => openConfirmation("csv"));
  $("open-image-commit").addEventListener("click", () => openConfirmation("images"));
  $("confirm-cancel").addEventListener("click", closeModal);
  $("confirm-dialog").addEventListener("cancel", closeModal);
  $("confirm-check").addEventListener("change", () => { $("confirm-action").disabled = !$("confirm-check").checked || !state.modal || writing(); });
  $("confirm-action").addEventListener("click", async () => {
    const modal = state.modal;
    if (!modal || !$("confirm-check").checked || !current(modal.generation) || writing()) return;
    const csv = modal.kind === "csv";
    if (csv ? (!canCommit() || state.preview !== modal.plan) : (!canDownload() || state.imagePlan !== modal.plan)) { closeModal(); return; }
    const plan = modal.plan;
    const generation = state.generation;
    const action = csv ? "commit" : "imageCommit";
    closeModal();
    if (!start(action)) return;
    notify(csv ? "正在提交已确认的草稿导入，请勿关闭页面…" : "正在按已确认清单下载本批图片，请勿关闭页面…");
    try {
      if (csv) {
        const saved = plan.snapshot;
        const data = await request("/product/import/shopify/commit", { body: multipart(saved, { confirmation_digest: plan.data.confirmation_digest, accept_warnings: "true" }), shopID: saved.shopID, token: saved.token });
        if (!current(generation)) return;
        state.result = data;
        showResult(data);
        notify("导入回执已返回。图片需另行预检和确认，不会自动迁移。", "success");
      } else {
        const data = await request("/product/import/images/commit", { body: { product_id: Number(plan.productID), confirmation_digest: plan.data.confirmation_digest, confirm_download: true }, shopID: plan.shopID, token: plan.token, json: true });
        if (!current(generation)) return;
        state.imageResult = data;
        $("image-result").textContent = `${data.replayed ? "历史下载回执（未重复下载）" : "本批迁移完成"}：${text(data.migrated_images)} 张；媒体 ID：${array(data.media_ids).join("、") || "无"}。如需下一批，请再次手动预检。`;
        notify("本批图片回执已返回。未自动开始下一批或其他商品。", "success");
      }
    } catch (error) { failure(error, generation, true); }
    finally {
      // Success OR uncertain failure consumes this UI confirmation. A fresh preview
      // is mandatory before any retry; server digests remain the final authority.
      if (current(generation)) {
        if (csv) { state.preview = null; $("accept-warnings").checked = false; $("preview-state").textContent = "本次确认已使用。再次操作前请重新预检。"; }
        else { state.imagePlan = null; $("image-state").textContent = "本次确认已使用。需要重试或继续下一批时，请先重新预检。"; }
      }
      finish(action);
    }
  });
  $("download-json").addEventListener("click", () => { if (state.previewReport) jsonDownload("import-preview.json", state.previewReport); });
  $("download-csv").addEventListener("click", () => {
    if (!state.previewReport) return;
    const rows = [["类型", "CSV 行", "字段", "说明"], ...diagnosticRows(state.previewReport).map((row) => [row.severity, row.row, row.field, row.message])];
    download("import-diagnostics.csv", "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  });
  $("download-result").addEventListener("click", () => { if (state.result) jsonDownload("import-receipt.json", state.result); });
  $("download-image-report").addEventListener("click", () => { if (state.imageReport) jsonDownload("image-report.json", { preview: state.imageReport, result: state.imageResult }); });
  window.addEventListener("pagehide", () => clearSession("页面会话已清除，请重新登录。"));
  sync();
})();
