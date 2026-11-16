import { Button, Heading } from "@modules/common/components/ui"
import LocalizedClientLink from "@modules/common/components/localized-client-link"
import { getTheme } from "@themes"
const Hero = () => {
  const theme = getTheme()
  return (
    <div className="h-[75vh] w-full border-b border-shop-border relative bg-shop-muted">
      <div className="absolute inset-0 z-10 flex flex-col justify-center items-center text-center small:p-32 gap-6">
        <span>
          <Heading
            level="h1"
            className="text-3xl leading-10 text-shop-fg font-normal"
          >
            {theme.hero.title}
          </Heading>
          <Heading
            level="h2"
            className="text-3xl leading-10 text-shop-fg font-normal"
          >
            {theme.hero.subtitle}
          </Heading>
        </span>
        <LocalizedClientLink href={theme.hero.ctaHref}>
          <Button variant="primary">{theme.hero.ctaLabel}</Button>
        </LocalizedClientLink>
      </div>
    </div>
  )
}

export default Hero
