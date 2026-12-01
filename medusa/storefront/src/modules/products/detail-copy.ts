export const detailCopy = {
  en: {
    breadcrumb: "Breadcrumb", home: "Home", lights: "All lighting", catalog: "Shop", details: "Product details", fixtureDetails: "Fixture details", description: "Product description",
    specs: "Specifications", material: "Material", finish: "Finish", collection: "Collection", weight: "Weight", dimensions: "Dimensions", voltage: "Voltage", source: "Light source", diameter: "Shade diameter", cord: "Suspension cable", coverage: "Warranty",
    flagshipMaterial: "Spun aluminum / matte lacquered metal", flagshipSource: "E27 socket · 40 W max · bulb not included", flagshipCord: "Adjustable up to 150 cm", flagshipWarranty: "2-year Forlz North limited warranty",
    noSpecs: "No additional specifications have been listed for this product.", shipping: "Shipping & delivery", shippingText: "Check the shipping policy for the delivery options and timing that apply to your destination.", shippingLink: "Shipping policy",
    returns: "Returns & warranty", returnsText: "Review the return conditions and warranty coverage before ordering.", returnLink: "Returns policy", warrantyLink: "Warranty policy", care: "Installation & care", careText: "Follow the instructions supplied with your product. Have a qualified electrician install hardwired lighting.",
  },
  zh: {
    breadcrumb: "当前位置", home: "首页", lights: "全部灯具", catalog: "商店", details: "商品详情", fixtureDetails: "灯具详情", description: "商品说明",
    specs: "商品规格", material: "材质", finish: "表面处理", collection: "系列", weight: "重量", dimensions: "尺寸", voltage: "额定电压", source: "光源", diameter: "灯罩直径", cord: "吊线", coverage: "保修",
    flagshipMaterial: "旋压铝／哑光烤漆金属", flagshipSource: "E27 灯座 · 最高 40 W · 不含灯泡", flagshipCord: "长度可调，最长 150 cm", flagshipWarranty: "Forlz North 两年有限保修",
    noSpecs: "该商品尚未列出其他规格。", shipping: "配送说明", shippingText: "请查看配送政策，了解收货地区适用的配送方式和预计时效。", shippingLink: "查看配送政策",
    returns: "退货与保修", returnsText: "下单前，请查看退货条件与适用的保修范围。", returnLink: "退货政策", warrantyLink: "保修政策", care: "安装与养护", careText: "请遵循商品随附的使用说明。需要接线的灯具应由具备资质的电工安装。",
  },
  de: {
    breadcrumb: "Brotkrumennavigation", home: "Startseite", lights: "Alle Leuchten", catalog: "Shop", details: "Produktdetails", fixtureDetails: "Details zur Leuchte", description: "Produktbeschreibung",
    specs: "Technische Daten", material: "Material", finish: "Oberfläche", collection: "Kollektion", weight: "Gewicht", dimensions: "Abmessungen", voltage: "Nennspannung", source: "Leuchtmittel", diameter: "Schirmdurchmesser", cord: "Pendelkabel", coverage: "Garantie",
    flagshipMaterial: "Gedrücktes Aluminium / matt lackiertes Metall", flagshipSource: "Fassung E27 · max. 40 W · Leuchtmittel nicht enthalten", flagshipCord: "Verstellbar bis 150 cm", flagshipWarranty: "2 Jahre eingeschränkte Garantie von Forlz North",
    noSpecs: "Für dieses Produkt sind keine weiteren technischen Daten angegeben.", shipping: "Versand & Lieferung", shippingText: "Die Versandbedingungen nennen die verfügbaren Lieferarten und Lieferzeiten für Ihr Zielgebiet.", shippingLink: "Versandbedingungen",
    returns: "Rückgabe & Garantie", returnsText: "Informieren Sie sich vor der Bestellung über die Rückgabebedingungen und den Garantieumfang.", returnLink: "Rückgabebedingungen", warrantyLink: "Garantiebedingungen", care: "Installation & Pflege", careText: "Beachten Sie die mitgelieferte Anleitung. Fest verdrahtete Leuchten müssen von einer Elektrofachkraft installiert werden.",
  },
} as const
export type DetailLocale = keyof typeof detailCopy
