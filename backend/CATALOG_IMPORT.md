# 多来源商品 CSV：显式格式与离线分批

## 必须指定来源格式

纯入口 [catalog_csv.py](app/services/catalog_csv.py) 的 `parse_catalog_csv(content: bytes, source_format: str)` 返回与 Shopify 解析器完全相同的外层键：`products`、`errors`、`warnings`、`row_count`、`digest`。

- `shopify`：直接调用已有 Shopify 解析器，不自动重命名或识别来源。
- `catalog-v1`：接受测试站导出的**精确、顺序固定的 39 列表头**，以及**精确的第二行中文说明**。只有完全匹配的说明行会被跳过。所有签名常量都在上述模块中；相似表头、其他版本、删除/改写说明行均拒绝。
- 不支持 `auto`。对两种文件套用同一种解析规则可能误读状态、库存或商品角标，因此必须显式选择。

这只是格式适配，不意味着完整原站迁移。没有价格、库存、重量的补猜；没有来源文件修改、DNS、网络抓图或数据库操作。提交服务仍必须执行店铺权限、币种确认、摘要确认、创建草稿、冲突拒绝和整批事务。

## catalog-v1 的精确行为

### 可以表达的字段

常规标题、供应商、handle、变体价格/SKU/条码/选项、图片元数据按共同模型校验。特有字段改名如下：

| MyFY 字段 | 公共字段 |
| --- | --- |
| `Body（Html）`（全角括号） | 安全转换后的 `body_html` |
| `Meta Title` / `Meta Description` | `meta_title` / `meta_description` |
| `Variant Cost Price` | `cost_price` |
| `Variant Qty` | 单一汇总库存 `qty` |

`Status=1/2` 保存在 `source_status` 字符串中，**不能套用 Shopify 的 active/draft 语义来直接上架**；目标仍为导入草稿。`Variant Type=1` 限定只能有一个变体，`2` 表示来源多规格类型；只校验，不当本站商品类型写入。

每个变体必须显式具有 `Variant Price`、`Variant Qty`、`Variant Grams`、`Variant Weight`、`Variant Weight Unit`。非负及精度要求沿用共同模型；负库存（如 `-1`、`-3`）拒绝，不改成0。来源显示重量必须等于克数按单位换算后保留两位小数的结果；否则拒绝，不根据其中一列修正另一列。支持 `g/kg/oz/lb`；例如 `870g` 与 `30.69oz` 在两位显示精度上是一致的，不应误判为重量冲突。

`Tags` 在此版本说明中是「商品角标」，**不映射成 Shopify 商品标签**。`Spu`、副标题、专辑、Meta Keywords、虚拟/实际销量、库存策略、Remote Id、Variant Note 和 Tags 等共同模型尚未承载的非空字段产生逐行警告，不静默声称迁移成功。源 `id` 不是目标数据库ID，也只用于关联校验并警告不导入。

### 续行与导出器特例

- 同一 handle 可以非连续出现；同一来源 id 不得映射到多个 handle，同一 handle 不得映射到多个非空来源 id。
- 缺 handle 时，只有在无标题的新行中，才能使用显式、已知来源 id 的唯一映射；id 也为空时拒绝，不能沿用前一商品猜测归属。未知 id、首行空身份或带新标题均不猜测。
- 已观察到该导出器的图片续行有 40 个单元格而表头39列。只接受如下**全部条件成立**的特例：第40格严格为空，非空字段恰为 `id`、`Handle`、`Image Src`、`Image Position`。只删除这一个尾随空格并记录警告。
- 带其他非空字段（包括 Alt）、多一个非空单元格、少列、两个额外空格等情况均拒绝；不任意填补/截断不平衡行。
- 图片续行不生成额外变体。URL 只保存元数据，不抓取，不创建媒体库文件。

## 容量与离线分批

单次 API 解析继续限制 **2MiB / 2,000数据行 / 200商品 / 100变体每商品**。第二行说明不计数据行，但诊断使用包含表头与说明的源逻辑行号（第一商品行是第3行）。有错误时 `products=[]`；原始字节SHA-256不变。

`prepare_catalog_batches(content)` 是纯离线预处理器：源文件最多 **4MiB / 10,000数据行**，不提高 API 提交上限。它按首次出现顺序聚合完整商品组，再生成符合单次边界的批次。不会切开同一商品的变体和图片；单商品无法放入批次时拒绝。所有批次均保留原始39列表头和说明行。正常非空数据单元格不做改价/改库存/去重；允许有警告的缺handle补全会在源诊断中说明。

返回值含：

- `digest`：整个原始文件的SHA-256；`row_count`、`product_count`。
- `batches`：每批 `content` 字节、摘要、字节数、行数、商品数、`source_rows`、错误列表及警告数。
- `source_rows`：第一个元素对应批次第3行，保留到原始文件的逻辑行映射，即便非连续商品被重新聚合，也可追溯。
- `errors/warnings`：全部映射回原始逻辑行，排序稳定。
- `can_import`：全源没有任何错误才为true；跨批次重复SKU仍作为全局错误。**拆分不解决重复SKU、不规避冲突检测。**

语法/身份歧义阻止生成批次；可读但有业务字段错误时，允许生成明确标记的 *review* 批次供检查，`can_import=false`。不能把“有CSV输出”当作“可以导入”；必须先修复来源数据并重新预检，不要只挑某些批次绕开全局重复错误。

### CLI（只写指定的新输出目录）

```powershell
# backend目录；选择自己的来源文件和全新输出路径。
.\.venv\Scripts\python.exe -m app.services.catalog_csv '原始导出.csv' --output '全新审阅目录'
```

输出 `catalog-review-batch-001.csv` 等和 `manifest.json`。输出目录已存在则拒绝，原文件只读。返回码0表示预处理没有错误；返回码2表示已输出诊断但仍阻塞，不表示已导入。大于4MiB在创建输出目录前拒绝。该CLI不连接数据库、不调用任何API；请勿把真实用户CSV提交到Git。

## 本次样本检查范围

人工授权上传的 MyFY样本只作本地只读检查：1,719,537字节，39列表头，3,615条数据记录（不含说明）、707商品、2,295变体，单商品最多99变体；1,320条图片续行有额外尾随空单元格。原始文件含重复SKU和负库存，需要保留为阻塞诊断，不能自动重命名或归零。

另一个标准 Shopify 样本为574,396字节、441数据行、11商品、240变体；它仍走 `shopify` 分支，不能套用 catalog-v1 的中文说明、尾随单元格或数字状态规则。本文不包含真实商品HTML/图片下载数据，也不将真实文件作为测试夹具。

## 回归测试

[合成测试](tests/test_catalog_csv.py)构造表头/说明、单变体/多变体、续行身份、精确尾随空格特例、负库存、重量冲突、跨批SKU、分组/行谱系、输出不可覆盖场景。测试覆写集成数据库fixture，不初始化业务数据库：

```powershell
.\.venv\Scripts\python.exe -m pytest tests/test_catalog_csv.py tests/test_shopify_csv.py -q
.\.venv\Scripts\python.exe -m ruff check app/services/catalog_csv.py tests/test_catalog_csv.py
```

开发者不能依赖离线批次清单代替提交前重验；服务端应把 `source_format` 纳入确认摘要，防止预检/提交使用不同格式。
