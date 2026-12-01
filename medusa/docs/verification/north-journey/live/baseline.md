# North 发布前公开页面基线

记录时间：2026-11-30 05:52:52 UTC+8（2026-11-29T21:52:52.960Z）。全新Chrome context、1440×900，无导入Cookie/账号；拦截所有非GET/HEAD请求。只浏览公开页及打开助手面板，未发送消息、加购、提交订单或付款。

| 项目 | 实际观察 |
|---|---|
| 首页 | HTTP200，标题Forlz North，直接取得Signature Pendant链接 |
| 旗舰handle | `danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room` |
| 旗舰图库 | 12个缩略按钮、`1 / 12`、`+56 more`；仍是旧版首屏12 |
| Torvella | HTTP200，真实handle `torvella-round-ceiling-light-sculptural-disc-flush-mount-modern-natural-bedroom-lighting` |
| Torvella光源 | 参数 `Integrated LED (Included · 6-Month LED Warranty)`；Buying Companion仍 `Bulbs are not included and need to be purchased separately.`，矛盾存在 |
| Torvella图库 | 首屏12、`+28 more` |
| 助手 | 浮钮 `AI 导购顾问`，面板标题 `Forlz North 照明导购顾问`，按钮 `发送`，主要界面中文 |
| 未捕获JS异常 | 两个商品页pageerror记录为空；不代表所有网络/控制台消息为零 |

依据：`baseline.json`存DOM观察及时间，`baseline-flagship.png`、`baseline-torvella.png`、`baseline-assistant.png`为公开页截图。此为修复发布前基线，不能记为修复后验收。本轮未测试移动端或AI真实回复。
