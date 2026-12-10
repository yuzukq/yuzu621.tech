/** ms 待ってから、ブラウザが手すきになった時(最長1秒待つ)に解決する。重い準備を演出と取り合わせないため */
export function whenIdleAfter(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(() => {
      if ("requestIdleCallback" in window) window.requestIdleCallback(() => resolve(), { timeout: 1000 })
      else resolve()
    }, ms)
  })
}
