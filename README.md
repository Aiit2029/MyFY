# MyFY / Forlz · AI-Native Multi-Brand Headless Commerce Platform

基于 **Medusa v2 (2.23.1) + Next.js 16 + PostgreSQL 17 (`pgvector`) + Redis 7** 构建的**单后端、多品牌独立站电商与 AI Agent 工程平台**。

一套核心后端同时驱动多套独立视觉、独立销售渠道、独立知识库范围的品牌独立站（**Forlz North** / **Forlz Craft**），完整打通 **Hybrid RAG + MCP 实时导购、Text-to-Analytics 经营助手、多模态 Catalog SEO 人工审核工作台（HITL）、AI Trace 可观测性与自动化 Eval 评测、支付宝沙箱支付、Cloudflare R2 对象存储、Mailpit 交易邮件与 Caddy 自动 HTTPS 公网部署**。

---

## 系统架构

```mermaid
flowchart LR
    U["Buyer / Recruiter"] --> Caddy["Caddy 2 (Auto HTTPS)"]
    Caddy -->|"north.forlz.com"| ShopA["Next.js 16 · Forlz North (Shop A)"]
    Caddy -->|"craft.forlz.com"| ShopB["Next.js 16 · Forlz Craft (Shop B)"]
    Caddy -->|"api.forlz.com /app"| Medusa["Medusa v2 Server + Admin UI"]
    Caddy -->|"mail.forlz.com"| Mailpit["Mailpit Web Inbox"]

    ShopA -->|"/api/ai-chat + Store API + UCP/MCP"| Medusa
    ShopB -->|"/api/ai-chat + Store API + UCP/MCP"| Medusa

    Medusa --> PG["PostgreSQL 17 + pgvector + pg_trgm"]
    Medusa --> Redis["Redis 7 (EventBus / Cache / Lock / Workflow)"]
    Medusa --> R2["Cloudflare R2 (S3 Media CDN)"]
    Medusa --> Alipay["Alipay Sandbox (RSA2 + Idempotent Webhook)"]
    Medusa --> Mailpit
    Medusa --> LLM["Unified LLM Layer (DeepSeek / OpenAI / Gemini)"]
```

---

## 核心工程亮点

### 1. 四大 AI Agent 工程闭环（统一适配 DeepSeek / OpenAI / Gemini + 离线降级）
- **前台 Hybrid RAG + MCP 导购助手**（`POST /store/myfy/chat` + 前台悬浮组件）
  - **混合检索与渠道隔离**：`pgvector` 语义向量 + `pg_trgm` 词法 + **RRF 融合排序**，严格按 `sales_channel_id` 隔离各品牌商品与上下文，杜绝跨店数据串扰。
  - **实时工具调用与一键结账**：按预算实时查价，直接输出带 `/buy/<variant_id>:1` 的商品卡片；订单查询强制校验已登录客户身份，防止 IDOR 越权。
  - **Prompt Injection 护栏与限流**：自动拦截提示词覆盖、系统密钥探测、跨客查单与 SQL 注入探测，同时对 `/api/ai-chat`、`/ucp/mcp`、`/buy/[items]` 实施速率限制。
- **后台 Text-to-Analytics 经营助手与异常巡检**（`/app/analytics`）
  - **绝不拼任意 SQL**：LLM 仅通过受控语义工具调用 **20 位 BigInt 定点精度聚合引擎**，严格按币种分桶（USD / EUR 永不跨币相加）。
  - 支持多店自然语言对比、导出 Markdown 经营周报、自动识别「已授权未捕获付款 / 高未付占比 / 高折扣率 / 日销骤降」异常，并可通过后台按钮或每日定时任务推送至 Mailpit / Webhook。
- **后台 Catalog SEO & 多模态上架审核工作台（Human-in-the-Loop）**（`/app/ai-catalog`）
  - 自动审计商品缺失 SEO、缺 SKU、异常售价、未核验库存与外链图片风险；结合视觉模型与正文提炼生成 **Before / After** 提案，强制经人工微调与批准才写入数据库或发布。
- **AI Trace 可观测面板 + 16 项自动化 Eval 评测**（`/app/ai-traces` & `npm run eval:ai`）
  - 每次 AI 调用（PII 自动脱敏后）持久化记录至 `myfy_ai_traces`，可视化 RAG 命中分、Tool Calling 轨迹、Guardrail 拦截事件、耗时与 Token 成本。
  - 内置 16 项黄金评测用例（覆盖检索引用、工具调用、安全护栏、多币种分析与 HITL 边界），已接入 GitHub Actions CI。

### 2. 多品牌电商内核与生产级基础设施
- **一套代码驱动多品牌独立站**：通过主题注册表与构建期校验（`forlz-north` / `forlz-craft` / `preview-neutral`），结合独立 Sales Channel 与 Publishable API Key 实现商品、SEO、站点地图与 AI 检索上下文全隔离。
- **支付宝沙箱支付模块**（`medusa/server/src/modules/alipay-sandbox`）：原生实现 RSA2 签名/验签、Webhook 幂等去重、部分/全额退款，支持真实支付宝沙箱网关与无私钥时的签名 Demo Simulator 双模式。
- **Mailpit 交易邮件闭环**（`medusa/server/src/modules/mailpit-notification`）：零依赖 RFC 5321 SMTP 客户端 + `order.placed` 事件订阅器，下单与 AI 巡检邮件可在公网 Web UI 实时验收。
- **安全商品 CSV 导入管线**：支持 `shopify` 与扩展 39 列 `catalog-v1` 双格式，dry-run 先行、整批 fail-closed、草稿隔离、SSRF 防护与魔数校验的图片本地化（直传 Cloudflare R2）。
- **UCP / MCP 协议与 SEO 完整度**：暴露 `/.well-known/ucp`、`/ucp/mcp`、`/llms.txt`、商品 Markdown 视图、JSON-LD 结构化数据与多店 sitemap。

---

## 仓库目录结构

```text
.
├── .github/workflows/ci.yml      # GitHub Actions：后端/前端类型检查、单测、AI Eval、生产构建
├── medusa/                       # 【当前活跃主平台】
│   ├── server/                   # Medusa 2.23.1 后端、Admin 扩展页、AI Agent、支付与邮件模块
│   ├── storefront/               # Next.js 16 多品牌独立站前端（forlz-north / forlz-craft）
│   ├── deploy/                   # 新加坡轻量云生产部署指南、Caddyfile、环境变量模板
│   ├── docker-compose.yml        # 本地开发编排（pgvector + Redis 7 + Mailpit）
│   └── docker-compose.prod.yml   # 生产编排（全栈 7 容器 + Caddy 自动 HTTPS）
├── backend/                      # 早期 Python FastAPI + MySQL 关系型原型（历史参考）
├── ddl.sql                       # 早期 MySQL 8.0 单租户多站建库参考 DDL
├── 安全基线.md                    # MySQL 多站数据隔离与安全基线清单
└── 接口表映射.md                  # 早期接口与表结构映射设计参考
```

---

## 快速开始

### 本地开发与测试

详细步骤见 [`medusa/README.md`](medusa/README.md)：

```bash
# 1. 启动本地基础依赖（PostgreSQL 17 + pgvector, Redis 7, Mailpit）
cd medusa
docker compose up -d

# 2. 启动 Medusa 后端
cd server
npm ci
cp .env.template .env   # 填入 DATABASE_URL / JWT_SECRET / COOKIE_SECRET / ADMIN_* 及可选 AI Keys
npm run db:migrate
npm run seed
npm run index:rag
npm run dev

# 3. 验证单测与 AI 评测
npm run typecheck
npm run test:unit       # 59/59 通过（导入、20位BigInt分析、支付宝沙箱、Mailpit、AI模块）
npm run eval:ai         # 16/16 黄金评测（100% 通过率，100% 护栏拦截率）
```

### 新加坡轻量云公网一键部署（Docker + Caddy 自动 HTTPS）

完整上线手册与 2 分钟演示路线见 [`medusa/deploy/DEPLOY_SINGAPORE.md`](medusa/deploy/DEPLOY_SINGAPORE.md)。

---

## 质量保障与验证结果

| 检查项 | 命令 | 状态 |
|---|---|---|
| 后端 TypeScript 类型检查 | `cd medusa/server && npm run typecheck` | 通过（0 error） |
| 后端单元测试 | `cd medusa/server && npm run test:unit` | **59 / 59 通过** |
| AI Agent 自动化评测 | `cd medusa/server && npm run eval:ai` | **16 / 16（100%，护栏拦截率 100%）** |
| 后端生产构建（API + Admin） | `cd medusa/server && npm run build` | 通过 |
| 前端类型检查 & 单元测试 | `cd medusa/storefront && npm run typecheck && npm run test:unit` | **36 / 36 通过** |
| 前端生产构建（Next.js 16） | `cd medusa/storefront && npm run build` | 通过 |
