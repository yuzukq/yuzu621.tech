"use client"

import { useEffect } from "react"

// プロフィールは3D空間(暗いPCの中の世界)と背景を揃えるため、ダーク(tech)固定にする。
// 保存したテーマはブログ側でだけ使う。SPA遷移(ブログからのLink遷移)ではlayout.tsxの
// 同期initスクリプトが再実行されないため、この副作用での適用が必要
export default function ThemeSync() {
  useEffect(() => {
    document.documentElement.dataset.world = "tech"
  }, [])

  return null
}
