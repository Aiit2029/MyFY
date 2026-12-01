# North 普通浏览补充复验

独立记录时间：2026-11-30 10:35 UTC+8（浏览器记录2026-11-30T02:35:04.755Z）。本机Chrome全新context，无导入账号Cookie；桌面1440×900、手机390×844。拦截非GET/HEAD；未访问购物车/结账、未加购、未请求AI、未改线上。

| 项目 | 实际操作和观察 | 结论 |
|---|---|---|
| 首页到旗舰 | 在真实`/us`点击`View Signature Pendant →`，等待URL切换，进入`/us/products/danish-design-pendant-light-nordic-scandinavian-multi-color-design-for-dining-and-living-room`，H1为Danish Design Pendant Light – Nordic Scandinavian Multi-Color Design for Dining and Living Room | 通过 |
| 桌面导航重复 | header显示ALL LIGHTING、SIGNATURE PENDANT、ABOUT、FAQS、CONTACT、SEARCH、ACCOUNT、Cart (0)；可访问角色中精确Menu按钮数量0，header文字无Menu | 本次未见重复Menu与完整导航 |
| 分类筛选 | `/us/store`初始11商品；实际点击页面Pendant Lights链接，URL变为`/us/store?category=pendant`，结果6商品：Nordic Lotus、Evanos、Stonea、Molten PVC、Molten Form、Danish | 通过，未混入Torvella |
| 价格与分类联合筛选 | 在上述结果实际点击Under $100，URL为`/us/store?category=pendant&price=under100`；仅Nordic Lotus $89、Evanos $85、Stonea $59、Molten Form $74，原$124及$140.39商品卡消失 | 本次Under $100路径通过；其余价格档未验 |
| pendant搜索 | GET访问`/us/search?q=pendant`，页面显示Showing 6 fixtures matching “pendant”；结果Danish、Molten Form、Molten PVC、Stonea、Evanos、Nordic Lotus；无Torvella；有Home / All Lighting / Search面包屑及分类入口 | 通过 |
| 手机搜索入口 | 390×844真实首页header直接显示Menu、SEARCH、Cart (0)；Search链接可见且href为`/us/search`，边界x267.875/y72.5/宽57.078/高15 | 无需开Menu即可看到入口 |
| JS异常 | 该完整浏览记录pageerror数组为空 | 无未捕获JS异常；不等同所有网络或console日志零错误 |

商品计数依据带价格的结果卡片；DOM中的页头Signature Pendant和页脚Danish Design Pendant链接不计入结果，避免误报8或6张。最初脚本在点击后立即读URL仍为首页，随后改为等待真实URL转换后明确成功，未据异步读取时机误报坏链接。本次没有复跑图库/导购回复，也不扩大为所有筛选组合验收。
