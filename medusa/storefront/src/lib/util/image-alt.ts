type Image = {url?:string;metadata?:Record<string,unknown>|null}
export function imageAlt(product:{title?:string|null;metadata?:Record<string,unknown>|null;images?:Image[]|null},url?:string|null,fallback?:string):string {
  const image=product.images?.find(i=>i.url===url)
  const imported=product.metadata?.myfy_import as {image_alt?:Record<string,unknown>}|undefined
  const value=image?.metadata?.alt || (url?imported?.image_alt?.[url]:undefined)
  return typeof value==='string' && value.trim()?value:fallback??product.title??''
}
