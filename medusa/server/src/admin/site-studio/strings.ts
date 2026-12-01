import type { Locale } from "./model"

const entries = {
  studio: ["Site studio", "站点工作台", "Website-Studio"],
  intro: ["Manage each storefront’s homepage, products and orders.", "按站点管理首页、商品与订单。", "Startseite, Produkte und Bestellungen je Shop verwalten."],
  choose: ["Choose a site to begin", "请选择要管理的站点", "Shop zum Bearbeiten auswählen"],
  chooseHint: ["Your choice is remembered on this device. Switching sites never changes your admin permissions.", "此设备会记住所选站点。切站只是切换工作范围，不会更改管理员权限。", "Die Auswahl wird auf diesem Gerät gespeichert. Ihre Admin-Rechte ändern sich dadurch nicht."],
  site: ["Site", "站点", "Shop"], current: ["Current site", "当前站点", "Aktueller Shop"],
  channel: ["Sales channel", "销售渠道", "Vertriebskanal"], language: ["Studio language", "工作台语言", "Studiosprache"],
  nativeLanguage: ["Change the language of the rest of Medusa in your profile.", "原生后台的语言可在个人资料中更改。", "Die Sprache der übrigen Medusa-Oberfläche ändern Sie in Ihrem Profil."],
  profile: ["Open profile", "打开个人资料", "Profil öffnen"],
  design: ["Design settings", "装修设置", "Shop-Gestaltung"], products: ["Products", "商品", "Produkte"], orders: ["Orders", "订单", "Bestellungen"],
  backToStudio: ["Back to site", "返回站点管理", "Zurück zur Shopverwaltung"], history: ["Version history", "版本记录", "Versionsverlauf"],
  editing: ["Edit", "编辑", "Bearbeiten"], viewPreview: ["Preview", "预览", "Vorschau"],
  openStudio: ["Work by site", "按站点管理", "Nach Shop verwalten"],
  widgetHint: ["Open a storefront’s channel-filtered workspace.", "打开仅列出所选渠道数据的工作台。", "Öffnet den nach Vertriebskanal gefilterten Arbeitsbereich."],
  loading: ["Loading…", "正在读取…", "Wird geladen …"], retry: ["Try again", "重试", "Erneut versuchen"],
  unavailable: ["Could not load verified data. Check the connection or service and try again.", "无法读取经核实的数据。请检查连接或服务后重试。", "Die Daten konnten nicht verifiziert werden. Verbindung oder Dienst prüfen und erneut versuchen."],
  auth: ["Your admin session or permissions do not allow this request. Sign in again or check your role.", "当前管理员会话或权限不允许此操作。请重新登录或核对角色权限。", "Ihre Sitzung oder Rolle erlaubt diese Anfrage nicht. Erneut anmelden oder Berechtigungen prüfen."],
  registryMissing: ["Site studio is unavailable. Check the Medusa service and its site configuration.", "站点工作台暂不可用。请检查 Medusa 服务和站点配置。", "Das Website-Studio ist nicht verfügbar. Prüfen Sie den Medusa-Dienst und die Shop-Konfiguration."],
  channelMissing: ["Site management is locked. Both sites need different, active sales channels. No products or orders have been requested.", "管理已锁定：两站必须分别配置不同且启用的销售渠道。未请求任何商品或订单。", "Gesperrt: Beide Shops benötigen unterschiedliche aktive Vertriebskanäle. Es wurden keine Produkte oder Bestellungen angefordert."],
  openNative: ["Manage in Medusa", "在原生后台管理", "In Medusa verwalten"], nativeScope: ["The Medusa list opens with this sales channel selected. You can change or remove its filter there.", "原生列表以当前渠道筛选打开；在原生后台可以更改或清除筛选。", "Die Medusa-Liste öffnet sich mit diesem Kanalfilter. Dort lässt er sich ändern oder entfernen."],
  sharedNote: ["Products can belong to several channels. Editing a shared product in Medusa can change it on other sites too.", "商品可关联多个渠道。在原生后台编辑共享商品时，其他站点的商品资料也可能改变。", "Produkte können mehreren Kanälen zugeordnet sein. Änderungen an gemeinsam genutzten Produkten können andere Shops betreffen."],
  createProduct: ["Create a draft for this site", "在本站新建草稿", "Entwurf für diesen Shop anlegen"],
  createFor: ["Create a product draft for {site}", "为 {site} 新建商品草稿", "Produktentwurf für {site} anlegen"],
  createNote: ["This draft will belong only to {site}. Set pricing and stock and publish in the native product details.", "草稿只关联 {site}。创建后会打开原生商品详情，请在那里设置价格、库存并发布。", "Der Entwurf wird nur {site} zugeordnet. Preise, Bestand und Veröffentlichung verwalten Sie anschließend in den Medusa-Produktdetails."],
  nativeCreation: ["Creating from Medusa’s product list uses the global default channel, not this site filter. Use “Create a draft for this site” to assign the right channel.", "原生商品列表的“新建”使用全局默认渠道，不会沿用本站筛选。要明确归属本站，请用“在本站新建草稿”。", "Das Anlegen in der Medusa-Produktliste nutzt den globalen Standardkanal, nicht diesen Filter. „Entwurf für diesen Shop anlegen“ weist den richtigen Kanal zu."],
  productTitle: ["Product title", "商品标题", "Produkttitel"], createDraft: ["Create draft", "创建草稿", "Entwurf anlegen"],
  titleRejected: ["Use a title of 1–120 characters without markup or control characters.", "请输入 1–120 个字符的纯文本标题，不含尖括号或控制字符。", "Geben Sie einen Titel mit 1–120 Zeichen ohne Markup oder Steuerzeichen ein."],
  productDuplicate: ["This product handle already exists. Check the product list or choose a different title.", "该商品路径已存在。请先检查商品列表，或使用不同的标题。", "Dieser Produkt-Handle existiert bereits. Prüfen Sie die Produktliste oder wählen Sie einen anderen Titel."],
  createUnknown: ["Creation was not confirmed. Search for “{title}” in {site} before creating anything else. Nothing was automatically retried.", "创建结果未确认。请先在 {site} 搜索“{title}”后再决定下一步；系统不会自动重试。", "Die Erstellung wurde nicht bestätigt. Suchen Sie zunächst in {site} nach „{title}“. Es wurde kein weiterer Versuch gestartet."],
  checkDraft: ["Search this site", "在本站查找", "In diesem Shop suchen"],
  orderScope: ["Only orders placed through this site’s sales channel are listed. Totals use the currency of each order.", "仅列出经本站销售渠道下单的订单；金额使用订单原币种。", "Nur Bestellungen aus dem Vertriebskanal dieses Shops. Beträge in der jeweiligen Bestellwährung."],
  shared: ["Shared product", "多渠道共享", "Mehrere Kanäle"], exclusive: ["This channel only", "仅此渠道", "Nur dieser Kanal"],
  search: ["Search", "搜索", "Suchen"], searchProducts: ["Search products", "搜索商品", "Produkte suchen"], searchOrders: ["Search orders", "搜索订单", "Bestellungen suchen"], clear: ["Clear search", "清除搜索", "Suche zurücksetzen"],
  product: ["Product", "商品名称", "Produkt"], order: ["Order", "订单号", "Bestellung"], status: ["Status", "状态", "Status"], channels: ["Availability", "渠道关联", "Kanäle"], date: ["Date", "日期", "Datum"], total: ["Total", "总额", "Betrag"],
  noProducts: ["No products are assigned to this channel.", "此渠道尚未关联商品。", "Diesem Kanal sind keine Produkte zugeordnet."], noOrders: ["No orders have been placed through this channel.", "此渠道暂无订单。", "Über diesen Kanal wurden noch keine Bestellungen aufgegeben."],
  noMatches: ["No matches in this channel.", "此渠道中没有匹配结果。", "Keine Treffer in diesem Kanal."], noPage: ["This page is empty. Return to the previous page.", "本页已无记录，请返回上一页。", "Diese Seite ist leer. Gehen Sie zur vorherigen Seite."],
  previous: ["Previous", "上一页", "Zurück"], next: ["Next", "下一页", "Weiter"], range: ["{start}–{end} of {count}", "第 {start}–{end} 条，共 {count} 条", "{start}–{end} von {count}"],
  published: ["Published", "已发布", "Veröffentlicht"], draft: ["Draft", "草稿", "Entwurf"], proposed: ["Proposed", "待审核", "Vorgeschlagen"], rejected: ["Rejected", "已拒绝", "Abgelehnt"], pending: ["Pending", "待处理", "Ausstehend"], completed: ["Completed", "已完成", "Abgeschlossen"], canceled: ["Canceled", "已取消", "Storniert"], archived: ["Archived", "已归档", "Archiviert"], requires_action: ["Action required", "需要处理", "Aktion erforderlich"],
  editor: ["Homepage editor", "首页编辑器", "Startseite bearbeiten"], revision: ["Revision {revision}", "修订 {revision}", "Stand {revision}"],
  noDraft: ["No draft saved. The editor starts with this site’s brand template.", "尚无已保存草稿，编辑器从本站品牌模板开始。", "Kein Entwurf gespeichert. Ausgangspunkt ist die Markenvorlage dieses Shops."],
  liveDefault: ["Live: brand default", "线上：首页品牌默认版", "Live: Markenvorlage"], liveCustom: ["Live: published design", "线上：已发布装修版", "Live: veröffentlichter Entwurf"],
  unsaved: ["Unsaved edits", "有未保存修改", "Ungespeicherte Änderungen"], savedDraft: ["Saved draft", "已存草稿", "Gespeicherter Entwurf"], noSavedDraft: ["No saved draft", "尚无草稿", "Noch kein Entwurf"],
  save: ["Save draft", "保存草稿", "Entwurf speichern"], publish: ["Publish", "发布", "Veröffentlichen"], rollback: ["Restore previous version", "恢复上一发布版", "Vorherigen Stand wiederherstellen"], reload: ["Load latest revision", "读取最新版本", "Aktuellen Stand laden"],
  saveFirst: ["Save a changed draft before publishing.", "请先保存有变化的草稿，再发布。", "Speichern Sie einen geänderten Entwurf vor der Veröffentlichung."],
  saved: ["Draft saved for {site}. The live homepage is unchanged.", "已保存 {site} 草稿；线上首页未变。", "Entwurf für {site} gespeichert. Die Live-Startseite ist unverändert."],
  hasPublished: ["The saved homepage has been published to {site}.", "已将保存的首页草稿发布到 {site}。", "Die gespeicherte Startseite wurde für {site} veröffentlicht."],
  restored: ["Previous homepage restored for {site}. Your saved draft is still available.", "已恢复 {site} 的上一发布版；已保存草稿仍保留。", "Der vorherige Stand für {site} wurde wiederhergestellt. Der gespeicherte Entwurf bleibt erhalten."],
  busy: ["Waiting for the server to confirm the change…", "正在等待服务器确认变更…", "Warten auf die Bestätigung durch den Server …"],
  conflict: ["This site has a newer revision. Your edits are still here. Copy anything you want to keep, then load the latest revision. Overwriting is disabled.", "本站已有更新版本，当前编辑仍保留。请先复制要保留的内容，再读取最新版本；不能强制覆盖。", "Es gibt einen neueren Stand. Ihre Eingaben bleiben hier. Kopieren Sie benötigte Änderungen und laden Sie den aktuellen Stand. Überschreiben ist gesperrt."],
  unconfirmed: ["The change could not be confirmed. Load the latest revision before trying another action.", "未能确认操作结果。请先读取最新版本，再进行其他操作。", "Die Änderung wurde nicht bestätigt. Laden Sie vor einer weiteren Aktion den aktuellen Stand."],
  rejectedChange: ["The server did not accept this change. Check the fields and allowed image or link paths.", "服务端未接受修改。请检查字段，以及图片或链接路径是否已获准。", "Der Server hat die Änderung abgelehnt. Prüfen Sie die Felder und zulässigen Bild- oder Linkpfade."],
  fixField: ["Check: {field}{detail}.", "请检查：{field}{detail}。", "Bitte prüfen: {field}{detail}."],
  confirmPublish: ["Publish to {site}?", "确认发布到 {site}？", "Für {site} veröffentlichen?"],
  publishNote: ["The saved draft at revision {revision} will replace this site’s live homepage in all three languages. The other site is not changed.", "将用修订 {revision} 的已保存草稿替换本站三种语言的线上首页。另一站不变。", "Der gespeicherte Entwurf (Stand {revision}) ersetzt die Live-Startseite dieses Shops in allen drei Sprachen. Der andere Shop bleibt unverändert."],
  confirmRestore: ["Restore the previous homepage for {site}?", "确认恢复 {site} 上一版首页？", "Vorherige Startseite für {site} wiederherstellen?"],
  restoreNote: ["This changes the live homepage, not your saved draft. Restoring the first publication returns the site to its brand default.", "这会改变线上首页，不会删除已保存草稿。如果当前是首次发布，将恢复品牌默认首页。", "Dies ändert die Live-Startseite, nicht den Entwurf. Vor der ersten Veröffentlichung gilt die Markenvorlage."],
  discardTitle: ["Discard unsaved edits for {site}?", "放弃 {site} 的未保存修改？", "Ungespeicherte Änderungen für {site} verwerfen?"],
  discardNote: ["Only unsaved changes in this editor will be lost. Saved drafts and published pages are kept.", "只会放弃本编辑器尚未保存的内容，不会删除已存草稿或已发布页面。", "Nur ungespeicherte Eingaben gehen verloren. Gespeicherte Entwürfe und veröffentlichte Seiten bleiben erhalten."],
  discard: ["Discard and continue", "放弃修改并继续", "Verwerfen und fortfahren"], cancel: ["Cancel", "取消", "Abbrechen"],
  copy: ["Homepage copy", "首页文案", "Startseitentexte"], contentLanguage: ["Content language", "文案与预览语言", "Inhaltssprache"], title: ["Hero title", "主标题", "Titel im Titelbereich"], description: ["Description", "简介", "Beschreibung"], cta: ["Button label", "按钮文案", "Schaltflächentext"], collectionTitle: ["Collection heading", "精选栏目标题", "Kollektionsüberschrift"],
  appearance: ["Artwork & colour", "图片与主色", "Bild und Farbe"], heroImage: ["Hero image", "首页主图", "Titelbild"], imageHelp: ["Leave blank for the brand default. Use an existing image under /themes/forlz-{id}/ or the configured public image CDN (JPG, PNG, WebP or AVIF).", "留空使用品牌默认。填写 /themes/forlz-{id}/ 内已有图片或已登记的公开 CDN 图片（JPG、PNG、WebP、AVIF）。", "Leer lassen für die Markenvorlage. Vorhandenes Bild unter /themes/forlz-{id}/ oder im freigegebenen öffentlichen Bild-CDN verwenden (JPG, PNG, WebP oder AVIF)."],
  heroHref: ["Button destination", "按钮目标路径", "Schaltflächenziel"], linkHint: ["Use a storefront path such as /store or /products/handle, without a country code, query or domain.", "填写 /store 或 /products/handle 等站内路径，不含国家前缀、参数或域名。", "Shop-Pfad wie /store oder /products/handle ohne Länderkürzel, Parameter oder Domain."], accent: ["Accent colour", "主色", "Akzentfarbe"],
  sections: ["Homepage sections", "首页栏目", "Startseitenbereiche"], sectionHelp: ["Select at least one section. Shown sections appear in this order.", "至少显示一个栏目。勾选的栏目将按此顺序显示。", "Mindestens einen Bereich auswählen. Die sichtbaren Bereiche erscheinen in dieser Reihenfolge."],
  hero: ["Hero", "首屏", "Titelbereich"], categories: ["Categories", "分类", "Kategorien"], collection: ["Collection", "精选商品", "Kollektion"], guide: ["Buying guide", "购物指南", "Kaufratgeber"], up: ["Move up", "上移", "Nach oben"], down: ["Move down", "下移", "Nach unten"],
  navigation: ["Homepage quick links", "首页快捷导航", "Schnellzugriff der Startseite"], navHint: ["Optional links on the homepage, not the global menu. Add a destination and a label in each language (up to 8 links).", "此处仅编辑首页快捷链接，不更改全站主导航。每项需填写目标路径和三种语言的名称，最多 8 项。", "Optionale Links auf der Startseite, nicht im Hauptmenü. Je ein Ziel und ein Text pro Sprache, maximal acht Links."],
  emptyNav: ["No quick links in this design.", "此设计暂无快捷链接。", "Dieser Entwurf enthält keine Schnellzugriffe."], destination: ["Link destination", "链接目标", "Linkziel"], label: ["Link label", "链接名称", "Linktext"], add: ["Add link", "添加链接", "Link hinzufügen"], remove: ["Remove", "移除", "Entfernen"],
  preview: ["Storefront preview", "前台预览", "Shop-Vorschau"], market: ["Preview market", "预览市场", "Vorschaumarkt"], marketNote: ["Language does not change the market. Prices, currency and availability depend on the configured Medusa region; no exchange rate is simulated.", "切换语言不会改变市场。真实报价、结算币种与可售性取决于 Medusa 区域配置；此处不模拟汇率。", "Ein Sprachwechsel ändert den Markt nicht. Preise, Währung und Verfügbarkeit richten sich nach der Medusa-Region; es wird kein Wechselkurs simuliert."],
  desktop: ["Desktop", "桌面", "Desktop"], mobile: ["Mobile", "手机", "Mobil"], expand: ["Expand preview", "放大预览", "Vorschau vergrößern"], close: ["Close preview", "关闭大图预览", "Große Vorschau schließen"],
  previewMissing: ["Preview unavailable. Configure a distinct storefront origin for this site.", "预览不可用。请为本站配置独立的前台来源地址。", "Vorschau nicht verfügbar. Eine eigene Shop-Adresse für diesen Shop konfigurieren."],
  previewInvalid: ["Preview paused. Complete the marked fields to reconnect.", "预览已暂停，完善提示字段后会重新连接。", "Vorschau pausiert. Nach Korrektur der angegebenen Felder wird sie erneut verbunden."],
  connecting: ["Connecting to storefront…", "正在连接本站前台…", "Verbindung zum Shop wird aufgebaut …"], connected: ["Connected to storefront", "已连接本站前台", "Mit dem Shop verbunden"],
  notReady: ["Preview has not connected. Check the storefront URL, allowed admin origin and region configuration.", "预览尚未连接。请检查前台地址、允许的后台来源及区域配置。", "Keine Verbindung zur Vorschau. Shop-Adresse, erlaubte Admin-Adresse und Region prüfen."],
} satisfies Record<string, [string, string, string]>

export type TextKey = keyof typeof entries
export type Translate = (key: TextKey, values?: Record<string, string | number>) => string
export function translator(locale: Locale): Translate {
  const index = { en: 0, zh: 1, de: 2 }[locale]
  return (key, values = {}) => entries[key][index].replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match))
}

export function statusText(status: string, say: Translate): string {
  const supported = ["published", "draft", "proposed", "rejected", "pending", "completed", "canceled", "archived", "requires_action"] as const
  const key = supported.find(item => item === status)
  return key ? say(key) : status
}
