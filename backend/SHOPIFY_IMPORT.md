# Shopify 商品 CSV 批量导入（第一版）

## 当前支持范围

后端提供「预检 → 人工确认 → 整批创建草稿」接口，适用于**传统英文列名的 Shopify 商品导出 CSV**。这不是完整 Shopify 店铺迁移工具，也不保证支持 Shopify 所有年代、语言或应用生成的 CSV。

- 只创建商品和变体，不更新/覆盖已有商品；目标商品固定 `status=0`（本项目导入草稿约定）。来源 `active`、`draft`、`archived` 仅作为来源记录保存，不代表本站上架。
- CSV handle 保存在独立来源记录中，不充当 SPU。来源标识与 handle 用于防止重复导入；同一来源、相同文件且策略/摘要匹配时再次提交返回原结果，不重复创建。旧版缺策略或摘要不一致的回执会明确阻断，不能靠重导静默升级。
- 图片只保留经过语法检查的 URL、顺序、替代文本、变体关联位置；**不下载，不解析 DNS，不写入媒体库，不创建商品图片关联**。商品不会因为这次导入自动出现这些远程图片。
- 描述转换为只含转义纯文本的 `<p>` 段落。富文本格式、链接、图片、所有属性、脚本和样式被去除，并产生警告。
- 现已提供同源 `/admin/import` 上传工作台，也可调用后端 API。必须有目标店铺的访问权限；页面操作、独立图片迁移及默认关闭策略见 [工作台说明](IMPORT_WORKBENCH.md)。本轮未部署/启动业务服务器。
- 已使用用户提供的 Shopify 导出文件在隔离 SQLite/MySQL 完成预检、11商品/240变体创建草稿及重复提交测试（未导入业务库）。官方 Shopify 页面在当前环境不可访问，本说明依据已实现的字段契约、合成测试与该样本，不声称兼容所有最新导出格式。
- 另一份测试站导出使用 `source_format=fecify-v1`，规则与分批工具见 [CATALOG_IMPORT.md](CATALOG_IMPORT.md)；绝不自动猜测两种文件格式。

## 安全操作流程

1. 由管理员先审阅并执行本项目的商品导入表迁移；缺少或不兼容的导入表会返回 `503`，API 不自动建表。
2. 确认来源店铺和币种，保留原始 CSV。`source_store` 是 1–64 字符的小写来源标识，允许数字、点和连字符，首字符为字母或数字；不是 URL。例如 `my-shop.myshopify.com`。保持同一来源标识稳定，不要改名以绕过重复检测。
3. 调用预检接口；系统按 [导入策略 v1](IMPORT_POLICY.md) 自动将字段分类为规范接收、草稿暂存或硬阻断，不要求逐条选择处理规则。**parser错误、冲突或策略硬阻断都禁止整批导入**。
4. 查看系统给出的草稿暂存结论、目标店铺和数量。原始未映射字段将作为惰性来源快照保留，不启用库存/税务/履约等未验证语义。
5. 用**同一原始文件、同一目标店铺、同一来源和币种**提交，并携带预检返回的 `confirmation_digest`；摘要同时绑定策略与来源快照。不要将原始文件的 `digest` 误当确认摘要。
6. 有警告或策略待审项时必须明确提交 `accept_warnings=true`。这是授权创建隔离草稿，不是声明币种或业务语义已经核实；修改文件/参数或策略变化后须重新预检。
7. 核对返回的商品 ID 和草稿；导入来源商品不能通过通用保存接口上架，返回409。目录发布仅可走独立的 [双人核验与审计API](PUBLICATION.md)，不能通过接受警告、改策略JSON或换来源名绕过。该API只管理目录状态，不代表可结账或履约；已发布商品修改前必须审计撤回。

价格不带币种，CSV 本身不足以可靠推断货币：调用者必须声明三位大写 `currency`，且必须与目标店铺设置一致；不自动换汇。数量写入本站变体的单一汇总 `qty`，不代表 Shopify 多仓库库存或可履约库存同步。

### API

默认路由挂载于后端 API 前缀 `/apimanager/api`（若部署修改 `api_v1_prefix`，按实际配置替换）：

| 动作 | 路径 | 查询参数 | multipart 表单字段 |
| --- | --- | --- | --- |
| 预检 | `POST /apimanager/api/product/import/shopify/preview` | `shop_id` | `file`、`source_store`、`currency`、`source_format`（默认shopify） |
| 确认导入 | `POST /apimanager/api/product/import/shopify/commit` | `shop_id` | 同上，加 `confirmation_digest`、`accept_warnings` |

按系统现有登录机制携带 `Authorization: Bearer …`。返回遵循项目现有 `ok(data)` 包装；预检数据包含 `products`、`errors`、`warnings`、`row_count`、文件 `digest`，以及 `policy`、`confirmation_digest`、`conflicts`、`can_commit`、`already_imported`、`replay_blocked_reason`、`target_status` 与限制说明。来源快照只保存在数据库来源记录中，不作为额外原始HTML数据返回页面。

预检不会创建商品。提交时重新解析与校验、检查现有来源 handle/SKU 冲突，并在事务中写入。不要把接口返回成功等同于上架成功：返回的草稿状态与 `images_downloaded=0` 是刻意的安全边界。发生冲突会拒绝整批，不静默跳过。

## CSV 格式

- 严格 UTF-8，可带 UTF-8 BOM；不自动猜测 GBK/UTF-16/Excel 本地编码。
- 使用逗号分隔，英文列名区分大小写。含逗号、双引号或换行的值须按 CSV 标准双引号包裹，内部双引号写成 `""`。
- 必须有 `Handle`、`Title`、`Variant Price` 三列。重复列（包括仅大小写不同）、空列名、多/少单元格、未闭合引号和不合法引号会拒绝。
- 每个 handle **第一次出现的行**必须有标题和变体价格；价格 `0` 合法，空价格不合法。handle 要求小写 ASCII 字母/数字和段间连字符，最长 255 字符。
- 同一 handle 可以非连续出现，按首次出现顺序聚合。同一商品层字段重复填写时必须一致；空单元格表示沿用已有非空商品层值，不表示清空。
- 已有变体行只有 `Image Position`、没有 `Image Src`/Alt/Variant Image 时，校验其正整数后忽略孤立序号并警告，不猜测图片；孤立Alt或纯序号续行仍拒绝。
- 只有图片的续行不会新增变体。续行只要带了任一变体字段、选项字段或 `Variant Image`，就视为变体行并要求价格；没有变体也没有 `Image Src` 的续行会拒绝。
- 空白物理行不算数据行；诊断行号按逻辑 CSV 记录编号（表头为第 1 行）。带换行的描述仍只算一条记录。

### 最小示例（人工构造）

```csv
Handle,Title,Variant Price
linen-shirt,Linen Shirt,19.90
hat,Sun Hat,0
```

### 多变体与图片续行示例（人工构造，不会下载 URL）

```csv
Handle,Title,Body (HTML),Vendor,Tags,Status,Option1 Name,Option1 Value,Variant SKU,Variant Price,Variant Inventory Qty,Variant Grams,Variant Weight Unit,Image Src,Image Position,Image Alt Text
linen-shirt,Linen Shirt,<p>Soft linen</p>,Maker,"linen,summer",active,Size,S,LIN-S,19.90,5,250,kg,https://cdn.shopify.com/s/files/1/demo-shirt.jpg,1,Small linen shirt
linen-shirt,,,,,,,M,LIN-M,21.90,3,270,kg,,,
linen-shirt,,,,,,,,,,,,,https://cdn.shopify.com/s/files/1/demo-shirt-back.jpg,2,Back view
```

样例含状态、库存和图片警告；URL 仅用于演示，不要求真实存在。不要把 `Variant Grams=250`、`Variant Weight Unit=kg` 理解为 250 kg：该导出列始终是克数，显示重量换算为 `0.25 kg`。

## 字段映射

| Shopify 列 | 结果/限制 |
| --- | --- |
| `Handle` | 来源 handle，最长 255 字符；不写入 SPU |
| `Title` | 商品标题，最长 255 字符 |
| `Body (HTML)` | 先安全清洗成纯文本段落，处理后 UTF-8 ≤60,000字节；原始输入仍受文件/CSV单字段限额，超60,000有警告，不截断 |
| `Vendor` | 品牌/供应商文本，最长 64 字符 |
| `Tags` | 逗号分割、去空白、去重的字符串数组；不是本站集合 |
| `SEO Title` | `meta_title`，最长 255 字符 |
| `SEO Description` | `meta_description`，UTF-8 最长 60,000 字节 |
| `Status` | 仅接受 `active`、`draft`、`archived`；保留为 `source_status` 元数据 |
| `Option1 Name/Value` 到 `Option3 Name/Value` | 最多 3 组选项；名称/值最长 64 字符 |
| `Variant SKU` / `Variant Barcode` | 保留字符串（条码前导零不丢失），最长 64 字符 |
| `Variant Price` | 必填，非负小数，最多 2 位小数，最大 `9999999999.99` |
| `Variant Compare At Price` / `Cost per item` | 同价格约束；空值转为 `0.00` |
| `Variant Inventory Qty` | 非负整数，最大 `2147483647`；空值为 0；仅汇总库存并警告 |
| `Variant Grams` | 非负整数，最大 `2147483647`；另须满足换算后重量字段上限 |
| `Variant Weight Unit` | `g`、`kg`、`oz`、`lb`，空值按 `g`；重量由克数换算 |
| `Image Src` / `Image Position` / `Image Alt Text` | URL 元数据；位置为正整数；替代文本最长 255 字符 |
| `Variant Image` | 同一变体行的图片 URL 元数据，以变体位置关联 |

小数不接受负数、科学计数法、货币符号、千位分隔符、NaN/Infinity 或超过两位小数，输入不会静默四舍五入。派生显示重量例外：为适配 `Numeric(10,2)` 使用十进制四舍五入，发生精度损失时警告；原始整数克数仍保留。派生重量最大 `99999999.99`。

选项在商品首行定义，后续行可省略名称但必须提供每个已定义选项的值；不可中途新增/改名，不可跳过 Option1 而直接定义 Option2。选项名不区分大小写去重，重复选项组合不区分大小写拒绝。没有任何选项时，只允许一个默认变体，标题为 `Default Title`；Shopify 的 `Title` / `Default Title` 选项也可显式保留。变体顺序按出现顺序从 1 开始。

文件内非空 SKU 不区分大小写检查重复。导入服务还会检查目标店铺中已有 SKU；不把 SKU 用作更新已有商品的指令。

### 图片 URL 安全边界

允许最长 2048 字符的 HTTPS URL，主机必须是显式 ASCII 多级 DNS 名称；禁止凭据、IP 字面量（包括公网 IP）、localhost/内网和保留名称、尾点、片段、非 443 端口、反斜杠、空白/控制符。查询参数可保留。

这仅是**CSV解析阶段的语法限制，不是 DNS 解析或可下载性证明**。真实域名也可能解析到私网；CSV preview/commit与工作台展示不会解析、访问或渲染这些 URL。独立的图片迁移接口默认关闭，须重新执行域名白名单、全DNS结果检查、地址绑定/TLS及媒体内容校验，详见 [工作台说明](IMPORT_WORKBENCH.md)。URL 不得含秘密令牌，因为元数据会被保存。

## 容量与诊断

- 文件最多 **2 MiB**；最多 **256 列**、**2,000 数据行**、**200 商品**、**100 变体/商品**。
- `tags`、`options` 序列化 JSON 最大 60,000 字节；按默认 ASCII JSON 编码检查，避免汉字转义后超过 MySQL `TEXT` 容量。
- 使用标准库 `csv.DictReader(strict=True)` 并额外检查引号与列数；标准库单字段大小限制也生效。不会更改进程全局 CSV 限制。
- `errors` / `warnings` 的每项严格为 `{row: int, field: str, message: str}`，排序稳定。消息当前为英文，适合 API 调试。
- 编码/大小/表头/预扫描引号错误的 `row_count=0`。其他情况计入已解析的非空数据记录（包含无效行）；遇到第 2,001 行停止。超过商品数上限时也提前停止，不报告未处理行数量。
- `digest` 是**原始字节**的 SHA-256；BOM、换行格式或任何字节改变都会改变摘要。
- 有错误时整个 `products=[]`，调用方不得根据局部解析结果写入。警告按 [策略 v1](IMPORT_POLICY.md) 自动分类；确认仅授权草稿暂存，不代表忽略风险或解除发布隔离。

## 明确不支持的内容

不接受新版重命名列（例如 `URL handle`、`Price`、`Product image URL`）、本地化非 ASCII 表头或选项关联元字段表头 `Option1 Linked To` 等；请先在受控流程中映射成本文格式并核对语义。不要只是删掉报错列后盲目导入。

其他未实现列**只要非空就逐行产生警告**；当前提交服务会把这些原始列值保存在惰性来源快照中，不启用相应业务语义。包括 `Type`、`Product Category`、`Published`、`Variant Taxable`、`Variant Requires Shipping`、`Gift Card`、库存跟踪/策略、履约服务、Google Shopping、市场价格、税务和自定义 metafields 等。空的未知英文列可忽略；列名含非 ASCII 时整体拒绝，以免把本地化字段误当未实现字段。

不迁移集合/分类关系、运费配置、税率、销售渠道、插件数据、翻译、市场币种、多仓库数量、媒体文件、客户或订单。不根据 `Published` 或来源状态上架。需要这些语义时应扩展明确映射与测试，而不是宣称「完整兼容 Shopify」。

## 开发者契约与测试

纯解析器入口见 [shopify_csv.py](app/services/shopify_csv.py)：

```python
parse_shopify_csv(content: bytes) -> dict
# exact outer keys:
# products, errors, warnings, row_count, digest
# options = [{"name": str, "values": [str, ...], "position": int}, ...]
# images = [{"src": str, "position": int, "alt": str,
#            "variant_position": int | None}, ...]
```

变体字典只含可传给 `ProductVariant` 的数据字段：`title`、`price`、`compare_at_price`、`cost_price`、`sku`、`barcode`、`qty`、`gram`、`weight`、`weight_unit`、`option1`、`option2`、`option3`、`position`。金额和重量为两位小数字符串，数量和克数为整数。不输出数据库主键、`shop_id`、`product_id` 或媒体 ID。

[单元测试](tests/test_shopify_csv.py)全部生成合成 CSV，并覆盖编码/引号/列数/分组/选项/SKU/价格与模型边界/危险 HTML/URL/容量；模块覆写集成测试数据库 fixture，不初始化数据库：

```powershell
# 在 backend 目录执行；不要设置 FECIFY_TEST_MYSQL=1。
.\.venv\Scripts\python.exe -m pytest tests/test_shopify_csv.py -q
.\.venv\Scripts\python.exe -m ruff check app/services/shopify_csv.py tests/test_shopify_csv.py
```

运行完整集成套件前仍须遵守项目隔离数据库策略。纯解析器不会读取业务数据库、文件系统、环境配置或远程服务。
