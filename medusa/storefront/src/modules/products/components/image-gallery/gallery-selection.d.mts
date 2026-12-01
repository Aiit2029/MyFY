export function curateGallery<Image extends { url: string }>(
  images: Image[],
  showAll: boolean,
  limit?: number,
  selectedUrl?: string
): Image[]
