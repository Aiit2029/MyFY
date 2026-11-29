# 商品 CSV 导入契约 v1

实现：`server/src/import/` 为纯 TypeScript 解析/计划层；`src/scripts/import-products.ts` 从 Medusa container 读取分页快照，使用 core-flows 写入。没有新增依赖；测试使用既有 ts-node/SWC 和 Node 内置 test。Medusa 2.22.7 CLI 的严格参数解析不会透传 `--`，所以 npm 脚本以无 shell 子进程将 argv 编码为单个位置参数，runner 从 `ExecArgs.args` 解包。

## 字段映射

| 来源 | Medusa / metadata |
| --- | --- |
| Handle | `product.handle`，幂等自然键；小写字母/数字、单连字符分隔，最长255 |
| Title | `product.title`；首行必需，最长255 |
| Body (HTML) | `description` 保留原始 HTML（256 KiB）；店面服务端按白名单消毒，SEO/Markdown 使用有长度上限的纯文本 |
| Vendor / Type / Tags | `product.metadata.myfy_import.vendor / product_type / tags`；不猜测本地标签/类型实体 |
| Status / Published | 来源 metadata，不代表发布授权；目标只写 draft |
| Option1–3 Name/Value | 商品 options 与变体 options；名称连续、互异，每个变体值齐全，组合不重复 |
| Variant SKU | `variant.sku`，可空，最长64，不截断；非空时按大小写折叠检查全文件/跨 handle 冲突；空值按同商品选项元组匹配并标 missing_sku |
| Variant Barcode | `variant.barcode`，最长64；不推断全球唯一性 |
| Variant Price | 显式 CLI 币种时写 `prices.amount`（主币单位）；始终保留 raw_prices/raw |
| Variant Compare At Price / Cost per item | 仅 `variant.metadata.myfy_import.compare_at / cost`，不伪造售价规则 |
| Variant Inventory Qty | `raw_qty`，不写库存层；负数、非整数和超32位范围拒绝 |
| Variant Grams | 精确整数克 → variant.weight；空白不填0 |
| Variant Weight Unit | 原值保留；显式 g/kg/oz/lb 时以整数运算计算两位显示重量，舍入警告；空白不猜 g |
| Inventory Policy / Fulfillment Service / Taxable / Requires Shipping / Tax Code | 原值在 variant raw/unmapped，复核标记；不启用税务/物流/超卖规则 |
| Image Src / Position / Alt / Variant Image | `product.metadata.myfy_import.images`；附加 URL 需显式 flag；不抓取 |
| 其他列 | product 与 variant 的 unmapped；完整原单元格保存在 product.raw_rows，防止跨续行值被覆盖丢失 |

SKU 使用保守 Unicode 大写再小写折叠（扩展字符也检查冲突，可能比来源更严格），不改写实际 SKU。来源身份含控制字符拒绝。规范价格只接受非负十进制，最多两位小数、最多10位整数；整数库存/克数最多2147483647；显示重量最大99999999.99。标题255、供应商/规格64，原始描述256 KiB，SEO描述/标签 JSON 60,000 UTF-8 字节。文件上限 4 MiB、10,000 数据记录、1,000 商品、100变体/商品、256列；比旧 API 的2 MiB/2000行/200商品扩大，仅适用于串行 CLI。诊断行号是逻辑 CSV 记录，多行文本不会改变坐标。UTF-8 可带 BOM；拒绝不平衡单元格、错误引号、重复/本地化/混用新版 Shopify 表头。

图片契约按新架构采用 http/https **语法**检查（允许合成 example.com/example.invalid），不同于旧服务的 HTTPS 公共域名限制。不允许凭证、空白、反斜杠、超2048字符。解析阶段不证明目标公网可访问，也不执行 DNS 或下载。显式 --download-images 提交时进一步限制 HTTPS/公网地址并校验图片，见 README Task 08。description 与 raw_rows 都是不可信来源，只有 description 经店面白名单消毒后可渲染，raw_rows 不得直接渲染。

## Catalog v1

必须逐格匹配 `catalog-schema.ts` 的39列表头及中文说明行。仅允许40格、末格严格空、非空字段恰为 id/Handle/Image Src/Image Position 的续行例外。空 Handle 只有在已知来源 id 且无标题的续行才允许解析，id/handle 双向冲突阻断。来源 id 从不作为 Medusa id。

Body（Html）、Meta Title/Description、Variant Cost Price、Variant Qty 映射到公共字段；状态与规格类型只接受1/2，单规格类型必须恰为1变体。每个变体必须显式提供价格、库存、克数、重量和单位；重量必须与克数换算后的两位精度一致。Catalog v1 Tags 是来源角标，不擅自转换标签；原值保留在 raw_rows。

## 写入与边界

- 任何解析/计划阻断使 create/update/unchanged 清空，整批不写；needsReview 与动作计数可重叠，不是互斥分类。解析保留可识别产品用于错误报告，调用方必须经过计划层，不能直接消费带 errors 的部分数据。
- 商品来源记录包含格式、原字节 SHA256、handle/status、时间、版本、review_flags、稳定 content_hash；稳定摘要包含输入、格式、CLI 设置和版本，不含导入时间。原 CSV 改动即重新规划。
- 首次写入商品全部 draft；已发布商品连同同批其他商品一并阻断。此限制只覆盖 importer，并不是 Medusa admin 全平台发布禁令。
- 变体非空 SKU 按 SKU 匹配 id，空 SKU 按同 handle 内折叠大小写的选项值元组匹配，更新标题/描述/规范字段及导入 metadata，保留外部 metadata/其他渠道。不会删除既有变体；CSV 遗漏既有变体、已有选项名称改变、增加新选项值时明确阻断。现有选项值内的新组合可以新增变体；此路径未单独集成实测。
- 价格更新只接受已有导入记录且无其他币种/价格表/条件规则的简单价格；其他情况 `unowned_prices` 阻断，避免 workflow 替换其他人维护的价格。无币种时完全省略价格更新。
- `manage_inventory` 不覆盖，Medusa 默认 true；自动建库存项目不等于创建 inventory_level。本任务不实现 stock-location 设置。
- 无来源规格时必须提供 Medusa 所需的结构性 Title/Default Title，metadata.synthetic_default_option=true；不从这个占位推断实际尺寸或商品事实。
- 每件商品的完整变体集合一次交给一个 core workflow。模块内数据库事务和 workflow 补偿并非跨模块/跨商品单一 SQL 事务；前面成功的商品保留，异常报告列出成功 handle，停止后续写入。进程被杀、补偿失败时需人工检查；不保证崩溃后自动恢复。
- 预检读取到写入没有跨进程锁，必须串行运行且避免同时人工编辑。已存 hash 不用于检测导入后手工字段漂移。
- 报告路径在写商品前以独占创建预留，拒绝覆盖；报告只输出行号、诊断代码、handle 和计划/执行结果，不输出 source metadata、URL、环境凭证或 workflow 内部错误。磁盘故障仍可能导致执行成功但报告写入失败。
- 无自动删除、发布、税/物流配置、价格币种推断、真实库存写入；图片下载只在显式 --download-images --commit 时进行；未实现 parse-only CLI（纯函数可直接在离线测试中调用）。

Linux 可重复隔离集成测试：启动上述临时 PostgreSQL 并已有 TEST seed 后，在 `server/` 执行 `bash tools/verify-import.sh`。需要 Python3、jq、psql；生成新的 TEST handle/SKU 后缀，只增加合成数据，产物位于忽略的 `.import-reports/`。该脚本不是生产导入命令，不应指向业务库。HTTP 验证命令见 Task 02 记录。

## SEO（Task 05）

Shopify `SEO Title` / `SEO Description`、Catalog v1 `Meta Title` / `Meta Description` 同时写入 `product.metadata.seo_title` / `seo_description`，原始单元格继续保留。空列写空字符串，清除旧导入覆盖值，店面使用 fallback；其他外部 metadata 保留。冲突续行仍阻断。

Importer 版本从 1.0.1 升为 **1.1.0**：版本和规范字段参与 content_hash，因此既有草稿首次重导入会更新一次，随后相同输入/设置仍 unchanged；不会发布商品，已发布商品仍阻断。未批量重导入既有数据库草稿。

SEO 空白列保留既有人工 metadata，新商品不创建空 SEO key；非空列覆盖对应字段。导入器 1.1.1 纳入内容 hash，旧版本下次导入更新一次，随后幂等；人工 metadata 不进入来源 hash，空列不会清除人工内容。

Task 08 将当前版本升级为 **1.2.0**；图片下载策略、File module 复用及预览主题见 [README](../README.md#task-08隔离预览导入与中性主题)，验证边界见 [task-08](verification/task-08.md)。
