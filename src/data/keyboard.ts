// Fusion の設計データ(CorneV4_Case_Tilt6_Tent18_ThumbBare)と実機の写真から拾った値
export const keyboard = {
  name: "Corne V4",
  description:
    "いちばんの趣味は自作キーボードです。毎日使っている分割キーボードが組み上がるところを、ここでお見せします。",
  specs: [
    { label: "ベース", value: "Corne V4(46キー・左右分割)" },
    { label: "ケース", value: "Fusion で設計して 3D プリント" },
    { label: "傾き", value: "チルト 6° / テント 18°" },
    { label: "キーキャップ", value: "白の透過に赤と黒の差し色" },
    { label: "LED", value: "スイッチの下から青く光る" },
  ],
  stillImage: "/images/keyboard-still.webp",
} as const
