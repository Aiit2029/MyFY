# 商品导入工作台与受控图片迁移

## 页面入口与实际状态

后端已挂载 `/admin/import`（也接受末尾 `/`）。页面由 FastAPI 同源提供，不需要 Node 构建或 CDN。
使用已授权、配置正确的 MyFY 后端地址，加上 `/admin/import` 即为入口；**本轮未启动/部署业务服务器**，这不是当前 DSH GUI 的页面，也不是线上站点已更新的声明。

页面包括：

1. 登录账号或手动粘贴 access-token。凭证只在页面内存保存，刷新即丢失，不写 localStorage、sessionStorage、Cookie 或 URL。退出会请求撤销 token 并清除页面凭证；网络失败时仅能保证本地清除，需管理员核对服务端令牌撤销。
2. 选择目标 shop_id、实际来源币种、稳定来源标识、CSV 格式（Shopify / fecify-v1）与文件。
3. 预检：显示行数、商品/变体、错误/冲突/警告、商品清单；列表每页100项，可下载完整 JSON 或防公式注入的 CSV 诊断。
4. 接受警告后，再经独立确认对话框提交。文件、参数或凭证变化都会使确认失效；延迟响应不能恢复旧确认；重复点击不会并发提交。
5. 查看草稿商品 ID；选定某个商品后，**另行**预检和确认图片迁移。不会自动处理下一个商品/下一批。

API 返回的标题、警告及 URL 均作为文本显示，不执行 HTML、不显示远程图片、不创建外链预览。页面限制脚本/样式/API 同源并启用 CSP；这是单用途导入工作台，不是完整商品编辑器或商城前台。

CSV 规则见 [Shopify 说明](SHOPIFY_IMPORT.md) / [Fecify 说明](CATALOG_IMPORT.md)；自动处理决策见 [导入策略 v1](IMPORT_POLICY.md)。系统自动区分安全接收、草稿暂存与硬阻断，不把逐字段判断交给操作者。声明币种仅作目标一致性检查，不证明来源币种；测试站数据的 SKU/handle/负库存问题按保留并阻断处理，不自动改名、截断或归零。

预检及回执现在展示版本化策略表。确认仅授权本次草稿写入，不解除发布隔离；后端通用保存接口也禁止导入商品上架。旧回执缺少策略、策略/摘要不匹配或回执损坏会禁用提交并明确说明；未知字段的原始单元格只作为数据库惰性快照保留。独立的 [目录发布核验API](PUBLICATION.md) 已实现双人短期审核、审计发布/下架及修改失效机制，但此页面没有发布功能，目录状态也不等于可结账。已发布导入商品必须先审计下架，才能编辑或迁移图片；店铺规则变更也受保护。最新验证见README的目录发布增量记录。

## 图片功能默认关闭

CSV 的 preview/commit **始终不下载图片**。只有独立图片 commit 会联网，并要求全部满足：

- 已登录且有目标 shop_id 权限；目标是本站 CSV 导入建立的商品，具备唯一来源 manifest。
- 管理员完成图片迁移记录表的显式迁移。
- `IMAGE_MIGRATION_ENABLED=true`，并配置非空的精确域名白名单，例如 `IMAGE_MIGRATION_ALLOWED_HOSTS='["cdn.shopify.com"]'`。这只是配置示例，不是自动授权下载该域名或保证来源可用。
- 调用者先核对图片预检结果，再携带匹配的 `confirmation_digest` 和 JSON 布尔值 `confirm_download=true`。

配置由应用启动时读取，现有业务配置本轮未修改。使用真实来源之前，应另外确认版权/访问权限、供应商域名、出站网络策略、存储与备份容量。

### 图片 API

默认前缀 `/apimanager/api`，鉴权使用 `access-token` 请求头（后端亦支持 Bearer），全部带 `shop_id` 查询参数。

| 动作 | 路径 | 请求 |
| --- | --- | --- |
| 预览 | `POST /product/import/images/preview` | JSON `{ "product_id": 123 }` |
| 确认 | `POST /product/import/images/commit` | JSON `{ "product_id": 123, "confirmation_digest": "预检返回的64位摘要", "confirm_download": true }` |
| 读取迁移媒体 | `GET /product/import/images/media/{media_id}` | 携带同一店铺权限的鉴权头 |

预览不会解析 DNS 或下载；会短暂锁定数据库读取并回滚释放。返回当前批次图片关联、唯一 URL 总量、尚未完成 URL 数、开关状态及摘要。`remaining_images` 包含本批待下载项。

每次最多 **8个唯一 URL**，同 URL 的商品图/变体图复用一个媒体对象。一次完成后必须重新预检下一批；不会自动爬取整份 CSV。媒体路径为随机文件名，不使用来源文件名/URL/alt 构造路径；不会覆盖已有人工图片关联。

## 下载与内容安全边界

[下载器](app/services/safe_image_fetch.py)独立于应用配置和数据库：

- 只接受 HTTPS、443、精确小写 ASCII 多级 DNS 主机；禁止凭据、IP字面量、特殊用途/内网主机、Unicode/punycode、片段和控制字符。
- DNS仅解析一次，整个结果集必须全部为允许的公网地址；混合公网/私网、映射/过渡地址等整批拒绝。最多2个DNS工作线程；超时查询未结束前仍占名额，避免无限积压。
- 直接连接已检查的数值IP，TLS使用原始域名SNI和默认信任链/主机名验证，连接前后检查对端IP；不使用环境代理、不重定向、不自动重试/再次解析。
- 每URL默认最多30秒网络期限，DNS/连接/读取阶段上限5秒；整批60秒剩余预算传入下一URL。Header、wire、body均有限额；请求只接受 identity 编码。
- 输入和重新编码后的输出均最多2MiB。只接受静态 JPEG/PNG/WebP；不接受SVG/GIF/动画，MIME须与实际格式匹配；边长≤4096，像素≤1600万。
- Pillow进行verify/load后复制纯像素重新编码，去除EXIF/ICC/XMP等元数据和附加内容；JPEG/WebP重新编码可能有损，不是原文件字节保真迁移。
- 同一应用进程同时最多2个迁移批次，超出返回429。不是跨进程全局速率限制；生产仍需网关速率/存储配额、出站防火墙与监控。

限制：系统DNS调用和Pillow原生编解码不能在执行中被硬终止。DNS并发受限，图像资源受尺寸/字节/帧数限制并在处理前后检查期限；不把这些限制宣称为进程级强制CPU沙箱。实际外网DNS/TLS/CDN成功率未验证；所有本轮下载测试为模拟网络。

图片alt保存在来源manifest；当前商品图片表没有alt列，未自动迁移成完整无障碍媒体描述。公开商城媒体托管/CDN尚未实现，当前读取接口需店铺鉴权，不应把带token的URL写进公开商品页。

## 事务、重试与故障处理

[迁移服务](app/services/image_migration.py)先锁店铺/商品/规格/来源/记录，核对来源和关联，再释放事务锁进行网络下载。下载后重新锁定并核对相同摘要，防止把下载期间已修改的商品覆盖。

- 所有下载先成功才创建文件与数据库媒体/关联；数据库在一个事务保存，记录每个URL的媒体ID、路径、文件摘要及每批回执。
- 同一确认重试返回既有回执；并发相同确认在MySQL行锁下只产生一份文件与关联。
- 后续预检核对已有媒体/关联及文件SHA-256，丢失、损坏或人工修改将拒绝继续；不静默修复或替换。
- 提交前失败会回滚数据库并删除本次创建的文件；不删除其他文件。
- **文件系统和数据库不是分布式事务**。COMMIT开始后若报错，结果可能未知，因此保留文件防止删掉已提交引用。进程崩溃也可能留下孤立文件；需要人工按记录/文件清单对账，不能把整个上传目录删除。没有自动孤儿清理功能。
- 服务器上传目录需要可信本机权限；路径包含检查不替代阻止恶意本机进程并发更换目录/符号链接的OS隔离。

## 独立结构迁移

迁移工具不导入应用settings，不读取默认 `.env`，不会自动选中现库。以下命令只作操作说明，**本轮未对业务库执行**。先自行在进程环境设置 `MYFY_IMAGE_DB_URL`，不得将真实凭据放进共享日志或命令行参数。

```powershell
# backend目录；仅结构检查
.\.venv\Scripts\python.exe -m app.db.image_migration_schema --db-url-env MYFY_IMAGE_DB_URL
# 审阅报告、备份、停止所有写入后，才可单独批准以下写入
.\.venv\Scripts\python.exe -m app.db.image_migration_schema --db-url-env MYFY_IMAGE_DB_URL --expect-database APPROVED_DATABASE --apply --ack-maintenance
```

只增建 `product_image_migration`；验证signed BIGINT基础ID、FK/PK/可空性、MySQL LONGTEXT/InnoDB及额外约束。不改商品财务数据、不重置已有记录。此工具的version是结构契约标识，不另建财务迁移版本账本。MySQL DDL独立提交，异常后重跑只检查已有表，不删除重建。早期不兼容库仍须专项升级。

## 已执行验证（2026-11-15）

- 全套SQLite含真实Shopify原件只读验证：**1032 passed, 8 skipped, 1 warning，39.29s**。
- 全套MySQL：**1040 passed, 1 warning，43.14s**；主隔离库 `fecify_test_ac327a67e7304f1e9c6f5a5d3e90a9dc` 保留。另有专用迁移UUID库均保留，未DROP；未连接现有业务库。
- 下载器 **202项**模拟网络/内容测试；图片服务覆盖预检无网络、默认关闭、摘要失效、完整CSV→商品→图片关联、重复回执、下载/flush失败、下载期漂移、文件损坏、分批和MySQL同确认并发。
- UI **34项**Python测试；真实headless Chrome使用实际静态资源与被拦截的模拟API，验证登录/退出、同源请求、分页/完整诊断、CSV公式转义、过期响应、双重确认、图片分批、XSS、内存凭证，以及1440/1024/768/390/320宽度。不是浏览器连真实后端/真实数据库的端到端验收。
- 全量Ruff仅遗留 `tests/test_extended.py:26 F841`；本轮相关代码和测试无新增lint问题。warning为既有Starlette/httpx弃用；`git diff --check`通过（CRLF提醒）。
- 新增Pillow依赖（本轮锁定/安装12.3.0）仅项目虚拟环境；未修改全局Python/DSH配置。

可复验命令：

```powershell
.\.venv\Scripts\python.exe -m pytest -q
# 只创建新的UUID测试库，不使用现有库；凭据仍来自独立测试配置
$env:FECIFY_TEST_MYSQL='1'
.\.venv\Scripts\python.exe -m pytest -q -s
```

[可选浏览器测试](tests/ui/import-admin.browser.mjs)需要显式指定已安装的 `PLAYWRIGHT_CORE_PATH` 与 `CHROME_PATH`，运行 `node tests/ui/import-admin.browser.mjs`。未配置时明确SKIP，不自动安装浏览器或启动服务器。可选 `UI_SCREENSHOT_DIR` 写截图；测试请求全部拦截，无真实API访问。

### 追加实际浏览器→后端验证（2026-11-15 20:29）

用户要求亲自试流程后，另用真实Chrome连接临时loopback FastAPI后端和全新独立SQLite，未模拟API。原Shopify附件441行/11商品/240变体预检通过（0错误/1447警告）；页面接受警告与双重确认后实际写入11草稿/240变体/1批次/11来源；重复页面预检确认返回replayed且数据库无增长。预检前后商品计数为0，退出后token数为0；图片预检正常但enabled=false，无远程下载、无媒体文件/关联。

临时后端和浏览器已停止；原CSV hash未变，现有业务库未访问。此验证不代表生产发布，USD仍仅测试假设，也不代表警告字段已完整迁移。仓库外详细报告：`../../import-preflight/live-20261115-2024/实际流程验证.md`。本次未改应用源码；没有重跑上一节全套测试。
