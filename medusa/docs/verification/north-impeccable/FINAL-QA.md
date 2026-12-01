# Forlz North｜本机最终生产构建验收

**结论：本地候选通过本报告的匿名浏览验收。** [打开首页](http://127.0.0.1:4818/us) · [全部灯具](http://127.0.0.1:4818/us/store) · [旗舰详情](http://127.0.0.1:4818/us/products/danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room)。这不是线上发布；没有创建购物车、订单或付款，没有向客服发消息。

**构建：** 2026-11-30 12:20（UTC+8）完成最终浏览器验收。原生 Next.js 16.4.6 **Turbopack** 生产构建和 TypeScript 检查成功；编译 4.7 秒、TypeScript 6.2 秒。最终源码快照：`.runtime/candidate-UOqUGT`；[构建 ID](.runtime/candidate-UOqUGT/.next/BUILD_ID) 与 [运行日志](final-preview.log) 一致。`final-build.log`、`final-build-stderr.log` 包含完整构建输出；Node 对主题文件模块类型、Next 对旧 middleware 命名给出非致命提示。没有使用开发服务器或仅供展示的 HTML 替代真实 storefront。

## 1 · 视觉与页面覆盖

| 检查 | 桌面 1440×900 | 手机 390×844 | 小屏 320×740 |
|---|---|---|---|
| 改版前的旧版实拍 | [首页](before-desktop.png) | [首页](before-mobile.png) | 未要求 |
| 最终首页 | [首屏](after-home-desktop.png) | [首屏](after-home-mobile.png) | [首屏](after-home-narrow.png) |
| 最终目录 | [目录](after-catalog-desktop.png) | [目录](after-catalog-mobile.png) | 未单独测目录 |
| 最终旗舰商品 | [详情](after-product-desktop.png) | [详情](after-product-mobile.png) | 已测购买控件几何位置 |
| 页脚 | [页脚](after-footer-desktop.png) | [页脚](after-footer-mobile.png) | [页脚](after-footer-narrow.png) |
| 本机客服弹层，未发消息 | 未单独截图 | [已打开](after-dialog-mobile.png) | [已打开](after-dialog-narrow.png) |

- 旧版主图是暗罩下的吊灯餐厅实拍，手机标题盖住吊灯；最终页以同一张 1254×1254 原图单独呈现，桌面图文分栏、手机图片在标题下方，正下方标价 **From $140.39**。手机的客服入口已移到导航，不再挡住分类、商品卡或缩略图。
- 首页、目录、旗舰共七个已截图页面/尺寸组合，`document.documentElement.scrollWidth` 均等于视口宽度；所有实际可视图片均已解码，未发现允许的资源请求失败或未捕获 JS 异常。滚动后加载更多图片的全站表现及所有浏览器没有穷举。

## 2 · 真实浏览交互

| 动作（未触发购买） | 实测结果 |
|---|---|
| 手机导航 | 390 与 320 均仅一个可见品牌字标，`Cart (0)` 单行；客服、Menu、Search、Cart 四控件两两交集 **0 px²**。客服、Search、Cart 各 44×44，Menu 44×64。打开菜单后 Esc 关闭；打开客服后焦点进入弹层，Esc 关闭，焦点返回原客服图标。 |
| 商品分类与价格 | 1440/390 两端均逐个点击首页四种分类。Pendants **6**，Ceiling **2**，Wall **1**，Table & objects **3**；按标题/handle 匹配，分类可重叠。每个分类结果中的价格均逐行与同日公开快照比对。 |
| 搜索与购物袋 | 桌面、手机均从实际导航打开 Search，GET 提交 `Torvella` 返回真实商品 **From $150.00**；从购物袋入口抵达 `/us/cart` 并看见空车提示。不是仅检查 href。 |
| 详情选项与图库 | 旗舰初始 **30 cm / $140.39**，点选 **50 cm** 后两端都显示 **$204.20** 且 URL 反映新变体；点击图库下一张再上一张，恢复原图。未点加购或 Alipay。 |
| 页脚 | 三种宽度均有 5 条可见政策链接；截图和首页 JSON 记录 `Shipping / Returns / Warranty / Privacy / Terms` 的实际标签及目标。 |

## 3 · 购买区遮挡复测

首稿的 1440×900 首屏，客服盖住支付宝按钮右下方 **123×29 = 3,567 px²**，约占按钮 13.8%。最终客服位于图库侧 **(20,836,168×44)**，不与右侧 Add 按钮 **(963,757,412×48)**、Alipay **(838,817,537×48)** 相交，两按钮中心点的命中对象都是按钮本身。手机客服位于导航：390 为 **(181,10,44×44)**，320 为 **(141,10,44×44)**。三个宽度各测四个滚动位置；客服与 Add、Alipay 及可见的手机购买条交集全部 **0 px²**。

机器记录：[最终矩形与命中点](pdp-geometry.json) · [首稿矩形](first-candidate/pdp-geometry.json) · [实际交互结果](interaction-checks.json) · [构建与证据清单](FINAL-EVIDENCE.json)。

## 4 · 数据和授权边界

- 商品fixture只采自匿名可见静态商品展示，保留公开名称、价格、规格和真图，内部 ID 换为本地编号。[价格核对](fixture/verified-prices.json) 为 **11/11**，不是未来实时价格；[已缓存真图](fixture/media-map.json) **108** 张。真实交易库存、支付、物流与订单状态不在验收范围。
- 两个服务仅监听 `127.0.0.1`。预览的只读后端不转发任何请求；截图和交互验收不向生产发请求。匿名空车以外不开放购物车业务、账号、订单、结算或写请求；本地产品图深层浏览若访问未缓存的公开图片，只允许该店铺 CDN 图片目录。没有访问商家后台或使用真实密钥。
- 服务停止后，在本目录运行 `node preview.cjs serve` 恢复该已验收构建；无需重建或访问生产。方法和目录结构见 [README](README.md)。
