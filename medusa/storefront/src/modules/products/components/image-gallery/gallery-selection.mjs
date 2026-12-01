export function curateGallery(images, showAll, limit = 8, selectedUrl) {
  if (showAll || images.length <= limit) return images
  const visible = images.slice(0, limit)
  const selected = images.find((image) => image.url === selectedUrl)
  if (selected && !visible.includes(selected)) visible[limit - 1] = selected
  return visible
}
