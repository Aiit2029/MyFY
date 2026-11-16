// Advance by the actual page size (servers may clamp the requested limit).
export async function allPages<T>(fetchPage: (offset: number) => Promise<{ items: T[]; count: number }>): Promise<T[]> {
  const all: T[] = []
  while (true) {
    const { items, count } = await fetchPage(all.length)
    all.push(...items)
    if (all.length >= count) return all
    if (!items.length) throw new Error('Incomplete Store API catalog pagination')
  }
}
