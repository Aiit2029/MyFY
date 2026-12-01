import { Text, clx } from "@modules/common/components/ui"
import { VariantPrice } from "types/global"

export default function PreviewPrice({ price, isNorth = false }: { price: VariantPrice; isNorth?: boolean }) {
  if (!price) {
    return null
  }

  return (
    <>
      {price.price_type === "sale" && (
        <Text
          className="line-through text-ui-fg-muted"
          data-testid="original-price"
        >
          {isNorth && <span className="sr-only">Original price: </span>}
          {price.original_price}
        </Text>
      )}
      <Text
        className={clx("text-ui-fg-muted", {
          "text-ui-fg-interactive": price.price_type === "sale",
        })}
        data-testid="price"
      >
        {isNorth && price.price_type === "sale" && <span className="sr-only">Sale price: </span>}
        {price.calculated_price}
      </Text>
    </>
  )
}
