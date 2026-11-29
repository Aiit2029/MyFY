# Task 08 — 通用真实数据预览支持（仅合成验证）

日期：2026-11-21。基线 `dab1ae7337157eaee46cd0fb3ec6b4bf16e683c7`，始终位于 `feat/medusa-platform`。Node `v24.22.1`，Medusa `2.22.7`，Next `16.3.8`。没有访问真实导出目录、运行真实导入、切换分支、修改 main/backend 或 push。

## 已写代码

- Importer `1.2.0`：空 SKU 写入 null，添加 `missing_sku`，按同 handle 的折叠选项元组匹配既有变体；保留非空 SKU 冲突、选项重复、遗漏变体、已发布商品和整批阻断保护。保留有256 KiB上限的原始 HTML 描述，原有整体文件上限不变。
- `--download-images` 与 URL附加模式互斥；dry-run 仅计数、不联网下载。提交按商品排序去重，HTTPS、凭据拒绝、公网 IP/DNS固定、逐跳验证（最多3跳）、20秒/次、15 MiB、并发4、网络/超时/5xx最多3次尝试、Content-Type及magic匹配。测试开关不会暴露给CLI。
- File module 接收确定性文件名（local provider实际文件名前加时间戳）。哈希键→ID/URL映射保存在商品导入metadata，`retrieveFile` + `getAsBuffer` 检查存在性。完全未变且全部复用时不再调用商品写入；丢失文件重新下载。单图失败只省略该图并输出安全坐标；部分失败可再次重试。
- 核对安装的2.22.7声明：`types/dist/workflows/products/mutations.d.ts` 的真实创建工作流继承 `CreateProductDTO`，图片支持metadata；变体工作流没有图片关联输入，使用变体metadata `image_urls`。图库与卡片读取图片alt/商品导入alt映射，回退商品标题。
- 商品仍为draft/needs_review，无发布参数。成功下载后标记 `images_downloaded`，全失败保留 `external_images`，失败另加审核标记。
- 服务端 HTML 消毒白名单、全宽正文、移动表格横向滚动、HTTPS图片懒加载；meta纯文本160字符，JSON-LD/Markdown纯文本5000字符。新增精确依赖 `sanitize-html@2.17.0` / `@types/sanitize-html@2.16.0`。
- `preview-neutral`、原创本地SVG、可选主题首页文案、最新8件商品网格、方形裁切图/两行标题/价格。保留现有testids，搜索既有e2e未发现依赖旧首页字面文本。
- next image配置保留localhost，添加Shopify CDN与配置的后端主机；所有层级 `.import-reports/` 与 server/static 被忽略。

代码提交：`07580b9`（身份/HTML）、`0ceea7d`（下载）、`6cd5ac9`（消毒/SEO）、`3da437e`（主题/展示）。`081d7d3`（IP地址族隔离、Node主机名DNS固定回调、未变文件复用边界）。本文档为独立提交。

## 单元测试 / 类型检查 / 构建

| 命令 | 结果 |
| --- | --- |
| server `npm run test:unit` | 46/46通过，0失败 |
| storefront `npm run test:unit` | 28/28通过，0失败 |
| server `npm run typecheck` | 通过 |
| storefront `npm run typecheck` | 通过 |
| storefront `NEXT_PUBLIC_SHOP_THEME=preview-neutral NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY=pk_test npm run build -- --webpack` | 通过；完整构建只执行1次 |

图片测试通过临时 `node:http` 回环服务器生成带CRC/压缩像素的1×1 PNG，无互联网图片。覆盖错误Content-Type、magic不符、声明长度/流式超限、204空响应、重定向循环及私网跳转、500后成功/持续500、超时、网络重试、并发上限、URL凭据/协议/私网拒绝、排序/去重、删除后重新下载、无重复上传复用、alt与变体映射。另有不联网的IPv4/IPv6地址分类回归和localhost主机名传输测试，防止mapped IPv6规则误伤公网IPv4，并验证Node all-address lookup回调。报告测试验证没有源URL。SKU测试覆盖创建、unchanged、按选项更新和重复阻断；HTML测试覆盖危险元素/属性/协议、合法figure/img/table、文本/长度上限、alt回退及主题校验。

构建警告（未据此改动既有基础设施）：

- `MODULE_TYPELESS_PACKAGE_JSON`：原生TS主题模块按ESM重新解析。
- Next提示 `middleware` 文件约定弃用，建议改 `proxy`。
- Next内部 `dynamic-rendering.js`/`connection.js`/`next/server` 导入链使用 `process.cwd`，Edge Runtime不支持。

安装依赖时 npm audit 汇总提示2项（1 moderate、1 critical）；本任务未执行全仓强制依赖升级。没有宣称依赖审计通过。

## 集成测试

只运行单元测试中的合成HTTP服务器和注入File适配器。没有启动Postgres/Medusa/Next；未执行真实File module上传、商品工作流、数据库重新导入、Admin发布、库存/价格/销售渠道或完整e2e集成。类型声明检查不等同于工作流集成实测。

## 真实浏览器

未运行浏览器或截图。1280/390宽度仅做代码层面检查：正文已离开三列主区；图片宽度不超容器；表格自己滚动；网格使用两列/桌面三列；标题限制两行。真实渲染、图量下的长页面行为和溢出检测由reviewer截图验收，不能据代码检查宣称已通过。

## 未验证 / reviewer追加区

真实导出的兼容性、实际远程图片格式/跳转、第三方正文图片、媒体加载、并发下性能、DNS生产网络、File模块URL与本地文件存在性、重新导入后图片ID/排序、隔离库手动发布与店面可见性均未实测。图片上传成功后若商品工作流失败，可能留下未关联文件；报告提示检查先前已提交商品，不做自动破坏性清理。

Reviewer可在此追加通过/失败、计数、错误代码及环境结论，不得追加真实CSV单元格、URL、商品文本、凭据或真实图片。本任务无真实CSV、下载图片、报告、static上传、数据库或.env新增提交；最终检查 `git diff dab1ae7 -- backend/` 为空，忽略路径验证通过。


## Pass 2（合成验证，2026-11-21）

### 已写代码

- importer 1.2.1；Shopify 显式 tracker/policy 映射，缺列更新保留原值，不生成库存数量。catalog_v1 schema 的 Inventory Police/Inventory Police Type 有明确等价语义，分别处理 1/2 跟踪及 1/2/3 缺货策略；空值保持原行为。
- Store API 服务端商店列表与搜索；移除 InstantSearch 依赖/客户端/专用组件，无后端搜索模块。最新、标题使用原生分页；价格排序遍历所有轻量分页，避免 100 件截断。
- 列表显式请求 id/title/handle/thumbnail/created_at/images.url/images.metadata/variants.calculated_price，排除 description 和巨大原始导入 metadata；已核对安装的 Medusa 2.22.7 Store products query-config 允许字段/图片通配关系。详情继续完整字段，sitemap 保持原来的轻量字段。
- 单主图、缩略图、前后与键盘控制、编号 alt 回退；变体图片过滤保留。移动导航简化，选项可换行，移动操作区置于正常文档流。正文居中 760px，Description 标题；首页 View all products。

### 单元测试与静态检查

- server `npm run test:unit`：49/49；`npm run typecheck`：通过。
- storefront `npm run test:unit`：30/30；`npm run typecheck`：通过。
- storefront 修改的 TS/TSX 文件及新增 e2e 的 ESLint：0 errors，2 个既有 product-actions hook warnings（effect 内 setState、依赖数组）。
- 新增合成用例：Shopify blank/shopify/其他 tracker 与 continue/deny，缺列更新保留、旧哈希更新、catalog_v1 显式策略；列表排序与图库编号 alt。
- 新增 `e2e/mobile-layout.spec.ts`：TEST 商品的 home/store/product/cart 在 390px 检查 scrollWidth <= clientWidth，并检查商店及 TEST 查询结果。未运行，留给 reviewer 在 TEST DB 执行；不生成截图。

### 集成 / 未验证

未运行 importer、未访问数据库、未执行工作流或完整 e2e；未启动、停止或重启现有服务。此次不执行构建：当前 next.config.js 对 PORT=8002 仍选择 `.next/shop-a`，会与现有 dev 输出目录冲突；未为构建修改配置以免触发 dev 重启。上一轮构建结果不代表此次构建通过。

此节只记录合成测试与实现事实，不保存真实商品文本、HTML、图片或截图；真实导入后的库存语义与 TEST DB 完整 e2e 仍需 reviewer 验收。
