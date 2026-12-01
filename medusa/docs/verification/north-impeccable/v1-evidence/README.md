# North 本机视觉验收

## 范围和基线

- `before-desktop.png`（1440×900）、`before-mobile.png`（390×844）均为 2026-11-30 11:39 新加坡时间匿名浏览 `https://north.forlz.com/us` 时的首屏原图；同名 JSON 是 DOM 测量和网络摘要。没有继承账号、Cookie 或登录会话；只放行此页面和静态资源的 GET。两端各有一个由页面自动发起的 POST，在发送之前拦截。
- 旧版用深色渐罩覆盖餐厅吊灯原图，桌面标题与按钮置于左侧；手机标题与灯体重叠，两个 CTA 和三组卖点占满首屏。桌面底端的客服浮钮遮住第四条服务信息。两端均无页面横向溢出。首屏真实照片 `1790144470004.jpg` 在两端均已解码（1254×1254），不是占位图片。
- `fixture/catalog.json` 从当时公开 `/us/store` 中的 11 个商品详情读取，只选陈列字段，商品、变体和选项的 ID 全部改成本地编号；没有存储原始页面、请求头、订单、个人账户、真实密钥或生产连接。`verified-prices.json` 的每一项都与当时公开目录上渲染的起价逐项对照，不代表未来实时价格。售卖地区只模拟美国 / USD；不模拟库存、付款或物流。

## 预览

在此目录工作；无需访问生产、安装依赖或提供密钥：

```powershell
node preview.cjs build
node preview.cjs serve
```

首页 `http://127.0.0.1:4818/us`、目录 `http://127.0.0.1:4818/us/store`；详情可从商品卡进入。当前台运行时用 `Ctrl+C` 停止。若此机器已有同端口服务，脚本应报错退出，不抢占端口。已构建时只运行 `serve` 即可，无须重复构建。

- `build` 在 `./.runtime/candidate-*` 中复制允许的前端代码/公开图片，使用域内独立依赖副本、全新 `.next` 和显式环境白名单执行项目原本的 `next build`（默认 Turbopack）。先前首稿使用 `node preview.cjs build --webpack`，可用于对照。不写原工作树的缓存，不复制任何 `.env`；构建成功后才切换 `active-candidate.txt`。
- `serve` 在 4818 上运行上述 Next 的生产构建；4819 为仅从磁盘提供商品/照片的只读 fixture。两个入口均只监听 `127.0.0.1`。前台仅开放陈列、公开信息、无购物车凭据的 GET `/us/cart` 空态及静态资源；不开放购物袋变更、订单、账号、结账、AI、服务器操作或写请求。CSP 只允许本机连接及已知店铺 CDN 图片目录。非核心深层图库未缓存的原图在人工浏览时可能需要公共 CDN；服务端不代理到任何生产主机。
- `node capture.cjs --candidate` 使用匿名 Chromium，不使用现有个人浏览器。候选验收只允许本机 GET；对媒体域名，用磁盘真图满足请求或直接拦截，不访问生产或外部照片主机。包括 1440×900 与 390×844 首页/目录/旗舰详情，以及 320×740 首页导航。`node check-interactions.cjs` 验证商品规格、搜索、分类、空购物袋与购买按钮几何位置，不执行任何购买动作。`fixture/media-map.json` 记录 108 张真图的宽高和 SHA-256（含旗舰完整产品图库）。
- 仅在明确允许更新基线时才运行 `python collect-public.py`、`python prepare-media.py` 或无 `--candidate` 的 `node capture.cjs`；这些工具使用白名单公开 GET。修订设计后的验收不刷新这些现场记录。
