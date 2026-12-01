# North 上线后公开页面复验

最终记录：2026-11-30 06:12:04 UTC+8；Chrome独立无账号context，1440×900及390×844。全部非GET/HEAD请求被拦截，未发送导购问题、加购或付款。

| 项目 | 发布前05:52基线 | 发布后最终实测 |
|---|---|---|
| 旗舰图库 | 12 +56 more | 两视口8→68→8；选第68张Monochrome green后收起主图不变，aria-expanded=false |
| Torvella光源 | Included与需另购灯泡冲突 | 两视口参数Integrated LED Included；Buying Companion为Integrated LED light source is built in and included |
| 导购主要UI | 中文标题/发送 | 英文Lighting Concierge、英文placeholder、Send；保留中文快捷提问与双语说明 |
| 页面横向溢出 | 本轮新增 | 稳态桌面1440、移动390，滚动后同宽，无横溢 |
| 移动购买条/AI | 本轮新增 | sticky加购x200–374、y792–832；AI x223.06–374、y680–716，无重叠 |
| 未捕获JS异常 | 0 | 两视口0 pageerror；不等于所有网络/控制台错误为零 |

首批尝试在DOMContentLoaded后700ms就点击，遇到图库按钮/助手偶发无响应；无pageerror。最终等待networkidle（最多15s）并加2s后两视口首点均正常。原因未确证，可能与hydration/脚本就绪有关；本结果是稳定交互验收，不能证明首帧立即可操作或CLS已解决。不得隐去这一初始观察。

证据：`postdeploy.json`、`after-gallery-{1440,390}.png`、`after-mobile-controls-{1440,390}.png`、`after-assistant-{1440,390}.png`、`after-torvella-{1440,390}.png`。旗舰真实handle沿用baseline。未触碰checkout脚本、主报告或记忆。导购真实混合问题由主任务另验，此处仅打开面板检查UI。
