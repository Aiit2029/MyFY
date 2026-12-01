import type { Design } from "./design"

export function sampleDesign(title = "North light"): Design {
  return {
    copy: {
      en: { title, description: "A warm light.", cta: "Shop", collectionTitle: "Collection" },
      zh: { title: "灯光", description: "温暖的光。", cta: "选购", collectionTitle: "精选" },
      de: { title: "Leuchten", description: "Warmes Licht.", cta: "Entdecken", collectionTitle: "Kollektion" },
    },
    heroImage: "", heroHref: "/store", accent: "#96442e",
    sections: ["categories", "hero", "guide", "collection"],
    navigation: [{ href: "/about", labels: { en: "About", zh: "关于", de: "Über uns" } }],
  }
}
