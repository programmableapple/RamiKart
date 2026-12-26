const PAGE_SIZE = 100

/**
 * Load a paged list one page at a time.
 * `onProgress` gets everything loaded so far after each page.
 */
export async function fetchAllPages<T extends { _id: string }>(
  get: <R>(url: string) => Promise<R>,
  url: string,
  onProgress: (items: T[]) => void,
) {
  // Keyed by id, in case an item moves to another page while loading
  const items = new Map<string, T>()
  for (let page = 1; ; page++) {
    const batch = await get<T[]>(`${url}?page=${page}&limit=${PAGE_SIZE}`)
    batch.forEach((item) => items.set(item._id, item))
    onProgress([...items.values()])
    if (batch.length < PAGE_SIZE) return
  }
}
