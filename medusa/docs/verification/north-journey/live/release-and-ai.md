# North 发布与 AI 只读复核

复核日期：2026-11-30；下列本地时间均为 Asia/Singapore（UTC+8）。本次在约06:07切换后4小时27分钟执行，只读公开GET、Docker指定字段、候选state.json与PostgreSQL只读事务；未重建、切换、调用模型、创建购物车/订单或写数据库。仅本证据文件为本次新增写入。

## 对外 HTTP 与实际镜像

| 检查时间 UTC+8 | 对象 | 实际结果 |
|---|---|---|
| 10:34:42.895 | https://north.forlz.com/us | HTTP 200，curl exit 0 |
| 10:34:43.663 | https://craft.forlz.com/us | HTTP 200，curl exit 0 |
| 10:34:44.372 | https://api.forlz.com/health | HTTP 200，curl exit 0 |
| 10:35:59.285 | medusa-server | running、healthy；image `sha256:878667fe97e791c4e382`；StartedAt 06:07:05.249 |
| 10:35:59.285 | storefront-shop-a | running；image `sha256:319f37db26e1c745dfd9`；StartedAt 06:07:05.463 |
| 10:35:59.285 | storefront-shop-b | running；image `sha256:100b407dee43ac4a73b4`；StartedAt 05:51:41.100 |

HTTP使用 `curl --silent --show-error --max-time 20 --output NUL --write-out '%{http_code}' URL`，未跟随重定向。Docker限定 `com.docker.compose.project=medusa` 及上述service标签，仅输出 `.Image`、`.State.Status`、`.State.StartedAt`、后端`.State.Health.Status`。North与后端镜像前缀均与服务器 `/opt/myfy/releases/north-candidate-f8f8ba5b/state.json` 的 `candidate_ids` 一致，未输出配置环境、凭证、容器完整inspect或其他业务字段。StartedAt证明这两个容器本轮持续运行约4.5小时，不等同持续零错误/零重启的全程监控。

## Torvella 现有索引

10:36:44.131 UTC+8，在生产 PostgreSQL `myfy` 中使用 `BEGIN READ ONLY` / `ROLLBACK`，精确限定 `source_type='product'` 与 handle `torvella-round-ceiling-light-sculptural-disc-flush-mount-modern-natural-bedroom-lighting`，聚合结果如下：

| 指标 | 实测 |
|---|---:|
| 分块数 | 6 |
| distinct source_id 数 | 1 |
| 含完整旧矛盾句的块数 | 0 |
| 含完整纠正句的块数 | 1 |
| embedding 数组维度（distinct） | 3072 |
| embedding_vec 向量维度（distinct） | 3072 |

旧句匹配：`Bulbs are not included and need to be purchased separately.`；纠正句匹配：`Integrated LED light source is built in and included.`。以上是现存索引只读统计，不是重新执行修复。维度只能证明存储结构，不能独立证明embedding模型身份、向量语义质量或历史写入次数。本次未读向量值、原始商品正文、完整分块内容或其他商品。

## 生产混合问题的既有脱敏 trace

只查询 `myfy_ai_traces` 的 `agent='storefront_rag'`，时间窗口2026-11-30 06:07:00至06:12:00（右端不含），并要求输入预览同时包含 pendant、shipping、return。匹配数为1；仅在计数等于1时取该行非用户字段及有限派生统计，没有返回输入全文、客户字段、订单字段、签名链接或其他买家记录。

| 字段 | 实际值 |
|---|---|
| trace created_at | 2026-11-30 06:10:24.360 UTC+8 |
| provider / model | deepseek / deepseek-chat |
| status | ok |
| total_tokens | 5948 |
| latency_ms | 5204 |
| 工具 | search_catalog，ok=true |
| 政策命中路径 | /shipping、/returns |
| output_preview 长度 | 400字符 |
| 该预览可提取的美元金额 | $300、$140.39、$74 |

金额是截断预览里的文本匹配；其中$300不能自动视为商品报价（可能是提问预算），$74与$140.39也不能推定为完整推荐商品的最低/最高价格。未取到完整response，因此本次不能确认完整推荐价格区间。

费用政策证据边界：该400字符预览没有shipping/returns字样、百分比费用或相关费用句；源代码 `server/src/ai/guardrails.ts` 的 `redactPii` 最终 `.slice(0, 400)`，`trace.ts` 使用它保存output_preview。因此政策命中证明检索路径包含配送与退货，不能证明模型完整回答已准确写出20%等退货费用，也不能因截断预览缺失费用就判定实际回答漏答。本次未重复请求模型，不补造完整response、费用结论或完整价格范围。provider/model为应用记录，不独立证明上游实际路由。

## 其他已有证据与范围

同目录 `postdeploy.md` / `postdeploy.json` 记录06:12:04稳定交互复验：1440×900与390×844均见Torvella纠正文案、图库8→68→8并保留末尾选中图、英文助手主要控件；该检查没有发送AI问题。它是早先页面证据，与本次HTTP200/镜像/索引/trace互相补充；不能表述为10:34重新完成了全部浏览器业务流程。

本次仅确认上述时点的可用性、候选运行状态、特定索引一致性及原测试trace元数据。未验证真实付款、结账成功、全部政策语义、持续稳定性、完整AI回复或全站无错误。
