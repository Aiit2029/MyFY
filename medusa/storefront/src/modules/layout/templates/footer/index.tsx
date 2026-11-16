import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"
export default function Footer() {
  const theme = getTheme()
  return (
    <footer className="bg-shop-bg text-shop-fg border-t border-shop-border py-16">
      <div className="content-container">
        <p className="font-shop-heading text-xl mb-8">{theme.storeName}</p>
        <div className="flex gap-16 mb-8">
          {theme.footer.columns.map((column) => (
            <section key={column.title}>
              <h2>{column.title}</h2>
              <ul>
                {column.links.map((link) => (
                  <li key={link.href}>
                    <LocalizedClientLink href={link.href}>
                      {link.label}
                    </LocalizedClientLink>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <p>{theme.footer.contactText}</p>
        <p>{theme.footer.copyright}</p>
      </div>
    </footer>
  )
}
