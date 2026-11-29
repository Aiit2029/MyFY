const Radio = ({
  checked,
  "data-testid": dataTestId,
}: {
  checked: boolean
  "data-testid"?: string
}) => {
  return (
    <span
      aria-hidden="true"
      data-state={checked ? "checked" : "unchecked"}
      className="group relative flex h-5 w-5 shrink-0 items-center justify-center outline-none"
      data-testid={dataTestId || "radio-button"}
    >
      <span
        className={`flex h-[16px] w-[16px] items-center justify-center rounded-full border transition-all ${
          checked
            ? "border-shop-primary bg-shop-primary"
            : "border-grey-40 bg-white group-hover:border-grey-70"
        }`}
      >
        {checked && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
      </span>
    </span>
  )
}

export default Radio
