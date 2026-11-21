import type { ShopTheme } from './types.ts'
export const theme:ShopTheme = {
  id:'preview-neutral',storeName:'Store Preview',seoSiteName:'Store Preview',
  logo:{path:'/themes/preview-neutral/logo.svg',alt:'PREVIEW'},
  colors:{background:'#ffffff',foreground:'#171717',primary:'#171717',primaryForeground:'#ffffff',accent:'#eeeeee',muted:'#f5f5f5',border:'#dddddd'},
  font:{body:'system-ui, sans-serif',heading:'system-ui, sans-serif'},
  hero:{title:'Explore the collection',subtitle:'Browse products in this store preview.',ctaLabel:'Shop',ctaHref:'/store'},
  home:{featuredTitle:'Featured products',featuredSubtitle:'Explore the latest additions.'},
  nav:[{label:'Shop',href:'/store'},{label:'Search',href:'/search'},{label:'Cart',href:'/cart'},{label:'Account',href:'/account'}],
  footer:{columns:[{title:'Explore',links:[{label:'Shop',href:'/store'},{label:'Search',href:'/search'}]}],contactText:'Preview build — not a live store. Prices in USD.',copyright:'Store Preview'},
}
