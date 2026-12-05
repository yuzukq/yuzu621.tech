interface ScrollStopMarkersProps {
  count: number
  /** 1ステップあたりのスクロール量(vh) */
  vhPerStep: number
}

// ピン留め区間の中の止まり位置(ScrollGlide.tsx)。各ステップの帯の中央に置くのは、
// 境界には切り替えのヒステリシスがあり、そこに止まるとカードが行き来して見えるため
export default function ScrollStopMarkers({ count, vhPerStep }: ScrollStopMarkersProps) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          data-scroll-stop="step"
          className="pointer-events-none absolute left-0 h-px w-px"
          style={{ top: `${(i + 0.5) * vhPerStep}vh` }}
        />
      ))}
    </>
  )
}
