# 2026-11-30 本机组件隔离复验

使用本机 Chrome headless，390×844 / 1440×900；`node docs/verification/north-journey/run.cjs` 可重跑，无安装步骤。

直接编译实际 `VariantImageGallery`、`ImageGallery`、AI Assistant 及其 renderer，没有复制业务逻辑。使用项目 Tailwind 配置生成 CSS。Next Image/Link/路由通过轻量 adapter 适配普通 React；68张合成 SVG、一个末尾变体及 AI HTTP 回复由本机临时服务器提供。浏览器拦截所有非127.0.0.1请求。

| 验证 | 390px | 1440px |
|---|---|---|
| 默认缩略图数 | 8 | 8 |
| 查看全部 | 68 | 68 |
| 展开后收起 | 实点68→8，末尾选中图保持 | 同左 |
| 键盘展开/收起 | Enter展开、Space收起至8 | 同左 |
| aria-expanded | 展开true、收起false | 同左 |
| 末尾变体图片 | 成功，image/67.svg | 成功，image/67.svg |
| 首次页面文档宽度 | 390，无横溢 | 1440，无横溢 |
| AI回复表格 | 1个实际table，无裸分隔符 | 同左 |
| 表格及正文裸购买路径 | 2个可点击链接，正文不泄漏路径 | 同左 |
| 英文UI | 标题、输入框、发送及关闭控件可用 | 同左 |
| AI面板边界 | x16、宽358，文档宽390 | x1040、宽380，文档宽1440 |
| 未捕获JS异常 | 0 | 0 |

UI为英语优先，仍有明确的中文快捷提问和双语说明；不是“全部只用英文”。截图曾发现测试HTML缺少charset，已修正测试壳并重新生成证据，此问题不归因于生产组件。

证据：`results.json`、`gallery-390.png`、`gallery-1440.png`、`gallery-collapsed-390.png`、`gallery-collapsed-1440.png`、`assistant-390.png`、`assistant-1440.png`。测试结束自动删除生成的bundle及CSS，仅保留复跑脚本与证据。

首次隔离复测发现无法收起，随后修复并重新执行全部检查。默认8表示首屏仅提供8张缩略图、仍可访问全部68张，未从素材库删除图片。收起时若当前图不在原首8张，用它替换第8个缩略图以保持主图。图库6项单测及storefront类型检查通过。

边界：不是完整Next页面，不证明SSR/hydration首帧、整页布局、真实目录数据、线上服务、AI模型/政策召回、支付或登录通过。助手使用合成回复，只证明真实客户端渲染器和交互路径。图片使用标准img适配，不验证Next图片优化。仅修改图库相关生产文件，主验收表未修改。
