import type { Locale } from "../site-studio/model"

const copy = {
  title: ["Team access", "团队权限", "Teamzugriff"],
  intro: ["Choose which sites each employee can open and what they can do there.", "为员工分配站点，并指定他们在每个站点可以做什么。", "Legen Sie fest, welche Websites Mitarbeitende öffnen und was sie dort tun dürfen."],
  language: ["Workspace language", "工作台语言", "Arbeitsbereichssprache"],
  loading: ["Loading team access…", "正在读取团队权限…", "Teamzugriff wird geladen…"],
  unavailable: ["Team access is not available for this account.", "此账号目前无法使用团队权限。", "Der Teamzugriff ist für dieses Konto nicht verfügbar."],
  readError: ["The employee list could not be loaded. No permissions are shown.", "未能读取员工名单，暂不显示权限。", "Die Mitarbeiterliste konnte nicht geladen werden. Es werden keine Berechtigungen angezeigt."],
  retry: ["Try again", "重试", "Erneut versuchen"],
  current: ["Current employee", "当前员工", "Ausgewählte Person"],
  add: ["Add employee", "添加员工", "Person hinzufügen"],
  noEmployees: ["No employees yet.", "还没有员工。", "Es gibt noch keine Mitarbeitenden."],
  createHint: ["Create an employee account, then assign its first site.", "先创建员工账号，再分配第一个站点。", "Erstellen Sie ein Mitarbeiterkonto und weisen Sie ihm die erste Website zu."],
  employeeAccess: ["Site access for {name}", "{name} 的站点权限", "Website-Zugriff für {name}"],
  granted: ["Assigned sites: {count} of {total}.", "已授权 {count} / {total} 个站点。", "Zugewiesene Websites: {count} von {total}."],
  noneGranted: ["This employee has no site access.", "这名员工还不能访问任何站点。", "Diese Person hat keinen Zugriff auf Websites."],
  noSites: ["No sites are available yet.", "目前没有可分配的站点。", "Es sind noch keine Websites verfügbar."],
  roleGuide: ["What each role allows", "各职责的权限", "Berechtigungen je Rolle"],
  viewer: ["Viewer", "查看", "Ansicht"], catalog: ["Catalog", "商品", "Katalog"], orders: ["Orders", "订单", "Bestellungen"],
  viewerHint: ["Read products and orders.", "只读商品和订单。", "Produkte und Bestellungen lesen."],
  catalogHint: ["Read products and create draft products for this site only.", "查看商品，仅可为本站新建商品草稿。", "Produkte lesen und Produktentwürfe nur für diese Website anlegen."],
  ordersHint: ["Read orders only.", "仅可查看订单。", "Nur Bestellungen lesen."],
  none: ["No access", "无权限", "Kein Zugriff"],
  roleHint: ["Select “No access” to remove a site. Changes take effect when you save.", "选择“无权限”即可撤回该站点的授权。更改在保存后生效。", "Wählen Sie „Kein Zugriff“, um eine Website zu entziehen. Änderungen gelten erst nach dem Speichern."],
  filter: ["Find a site", "查找站点", "Website suchen"], filterHint: ["Search by name or site ID", "按名称或站点 ID 搜索", "Nach Name oder Website-ID suchen"],
  noMatches: ["No sites match your search.", "没有符合条件的站点。", "Keine Websites entsprechen Ihrer Suche."],
  clear: ["Clear search", "清除搜索", "Suche löschen"],
  save: ["Save access", "保存权限", "Zugriff speichern"], busy: ["Saving…", "正在保存…", "Wird gespeichert…"],
  unsaved: ["Unsaved changes", "有未保存的更改", "Ungespeicherte Änderungen"],
  saved: ["Saved access for {name}.", "已保存 {name} 的权限。", "Der Zugriff für {name} wurde gespeichert."],
  created: ["Account created for {name}.", "已为 {name} 创建账号。", "Das Konto für {name} wurde erstellt."],
  conflict: ["This employee’s access changed since you opened it. Reload the latest access before editing again.", "此员工的权限已被其他人更改。请重新读取最新权限后再编辑。", "Der Zugriff wurde inzwischen geändert. Laden Sie den aktuellen Stand, bevor Sie weiterbearbeiten."],
  unconfirmed: ["The save could not be confirmed. Reload the latest access before trying again.", "无法确认保存结果。请先重新读取最新权限，再决定是否重试。", "Das Speichern konnte nicht bestätigt werden. Laden Sie zuerst den aktuellen Stand."],
  saveRejected: ["The permissions were not accepted. Check the selected roles or reload the latest access.", "未能保存这些权限。请检查所选职责，或重新读取最新权限。", "Die Berechtigungen wurden abgelehnt. Prüfen Sie die Rollen oder laden Sie den aktuellen Stand."],
  reload: ["Reload latest access", "重新读取最新权限", "Aktuellen Zugriff laden"],
  discardTitle: ["Discard unsaved changes?", "放弃未保存的更改？", "Ungespeicherte Änderungen verwerfen?"],
  discardText: ["Your unsaved changes for {name} will be lost. Their saved access will not change.", "将放弃为 {name} 所做的未保存更改；已保存的权限不受影响。", "Ihre ungespeicherten Änderungen für {name} gehen verloren. Der gespeicherte Zugriff bleibt unverändert."],
  keep: ["Keep editing", "继续编辑", "Weiter bearbeiten"], discard: ["Discard and continue", "放弃更改并继续", "Verwerfen und fortfahren"],
  name: ["Name", "姓名", "Name"], email: ["Email", "邮箱", "E-Mail"], password: ["Password", "密码", "Passwort"],
  passwordHint: ["Use 12–128 characters.", "请输入 12 至 128 个字符。", "Verwenden Sie 12 bis 128 Zeichen."],
  accountNote: ["No invitation email is sent. Share the sign-in details privately. New employees start with no site access.", "不会发送邀请邮件。请私下告知员工登录信息。新员工默认不能访问任何站点。", "Es wird keine Einladungsmail versandt. Teilen Sie die Zugangsdaten vertraulich mit. Neue Mitarbeitende haben zunächst keinen Website-Zugriff."],
  create: ["Create employee", "创建员工", "Konto erstellen"], creating: ["Creating…", "正在创建…", "Wird erstellt…"],
  cancel: ["Cancel", "取消", "Abbrechen"],
  invalid: ["Check the name, email and password length, then try again.", "请检查姓名、邮箱和密码长度后重试。", "Prüfen Sie Name, E-Mail und Passwortlänge und versuchen Sie es erneut."],
  duplicate: ["This email is already in use.", "这个邮箱已被使用。", "Diese E-Mail-Adresse wird bereits verwendet."],
  createUnknown: ["Account creation could not be confirmed. Reload the employee list before trying again.", "无法确认账号是否已创建。请先重新读取员工名单。", "Die Kontoerstellung konnte nicht bestätigt werden. Laden Sie zuerst die Mitarbeiterliste neu."],
  reloadEmployees: ["Reload employee list", "重新读取员工名单", "Mitarbeiterliste neu laden"],
  handoff: ["Employee sign-in", "员工登录", "Anmeldung für Mitarbeitende"],
  handoffHint: ["Share this link with employees so they can open their assigned sites.", "将此链接发给员工，他们可在这里登录并进入已分配的站点。", "Teilen Sie diesen Link mit Mitarbeitenden, damit sie ihre zugewiesenen Websites öffnen können."],
} as const satisfies Record<string, readonly [string, string, string]>

export type TeamKey = keyof typeof copy
export type Say = (key: TeamKey, values?: Record<string, string | number>) => string
export function teamText(locale: Locale): Say {
  const column = { en: 0, zh: 1, de: 2 }[locale]
  return (key, values = {}) => copy[key][column].replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match))
}
