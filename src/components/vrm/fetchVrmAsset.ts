type ProgressListener = (loadedBytes: number) => void

interface Entry {
  promise: Promise<ArrayBuffer>
  loadedBytes: number
  listeners: Set<ProgressListener>
}

const entries = new Map<string, Entry>()

async function readWithProgress(response: Response, entry: Entry): Promise<ArrayBuffer> {
  // 進捗は「展開後のバイト数」で通知する。本番は content-encoding: br で配信されるため、
  // Content-Length(圧縮後)と比べると100%を超えてしまう。総量は呼び出し側が知っている前提
  if (!response.body) return response.arrayBuffer()

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    entry.loadedBytes += value.byteLength
    for (const listener of entry.listeners) listener(entry.loadedBytes)
  }

  const merged = new Uint8Array(entry.loadedBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged.buffer
}

// 同じ URL を複数のシーンが同時に読みにいっても fetch は1回にまとめる。public/ は
// max-age=0, must-revalidate で配信されるため、HTTP キャッシュでは同時に始まった2つの
// リクエストがまとめられる保証が無い。
// 取得済みのバッファはページを離れても解放しない: 再訪問時に再ダウンロードしないため
export function fetchVrmAssetBuffer(url: string, onProgress?: ProgressListener): Promise<ArrayBuffer> {
  const cached = entries.get(url)
  if (cached) {
    if (onProgress) {
      cached.listeners.add(onProgress)
      onProgress(cached.loadedBytes)
    }
    return cached.promise
  }

  const entry: Entry = { promise: Promise.resolve(new ArrayBuffer(0)), loadedBytes: 0, listeners: new Set() }
  if (onProgress) entry.listeners.add(onProgress)
  entry.promise = fetch(url)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: ${response.status}`)
      }
      return readWithProgress(response, entry)
    })
    .finally(() => entry.listeners.clear())
  entries.set(url, entry)
  // 失敗した Promise を残すと、以降の再試行も同じ失敗を返し続けてしまう
  entry.promise.catch(() => {
    if (entries.get(url) === entry) entries.delete(url)
  })
  return entry.promise
}
