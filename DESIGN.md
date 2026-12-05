# DESIGN.md — yuzu621.tech デザインシステム

サイト全体のデザイン規範。実装時は必ずこのファイルのトークン・パターンに従うこと。
ここにない色・サイズ・影をアドホックに追加しない(必要なら本ファイルを先に更新する)。

## 1. コンセプト

**「二つの世界を持つ、ゆずのサイト」**

- **TECH世界** (`data-world="tech"`): 深い夜のダークトーン + ミクティール(#39C5BB)の発光。プロフィールと技術ブログはこちら。
- **DAILY世界** (`data-world="daily"`): ミントがかった淡いライトトーン。日常ブログはこちら。
- カラーパレットは**初音ミク**由来: シグネチャーのティール(#39C5BB)を主役に、マゼンタ(#E12885)を差し色として少量だけ使う。
- 参考サイト(hoshimachi-suisei.jp)の要素を取り込む: 大判タイポグラフィ、余白を贅沢に使ったカードグリッド、上品なホバーモーション。英大文字のセクションラベルはブログのみ(プロフィールは §3)。

世界の切替はユーザートグルではなく**コンテンツ起点**(ブログカテゴリ / ページ)で行う。
`<html>` または世界のルート要素に `data-world` 属性を付け、配下はセマンティックトークンだけで描画する。

## 2. カラートークン

CSS変数で定義し、Tailwind v4 の `@theme inline` で `--color-*` にマップする。
コンポーネントからは **必ずセマンティック名**(`bg-surface`, `text-ink` 等)で参照し、生HEXを書かない。

```css
/* globals.css */
[data-world="tech"] {
  --bg: #0C1214;            /* ベース背景(ティールがかった近黒) */
  --surface: #121A1D;       /* カード・浮遷面 */
  --surface-hover: #182428;
  --ink: #E4ECEB;           /* 本文 */
  --ink-muted: #96A8A7;     /* 補助テキスト */
  --ink-faint: #5D6D6D;     /* さらに弱い(日付等) */
  --accent: #39C5BB;        /* ミクティール(主役) */
  --accent-hover: #5BD5CC;
  --accent-2: #E12885;      /* ミクマゼンタ(差し色。多用しない) */
  --border: rgba(228, 236, 235, 0.08);
  --border-strong: rgba(228, 236, 235, 0.16);
  --glow: 0 0 24px rgba(57, 197, 187, 0.18);  /* ティールの発光 */
}
[data-world="daily"] {
  --bg: #F4F9F8;            /* ミントがかった淡いグレー */
  --surface: #FFFFFF;
  --surface-hover: #EAF4F3;
  --ink: #253335;
  --ink-muted: #5C6E6D;
  --ink-faint: #8FA1A0;
  --accent: #0F8F86;        /* ティール(ライト背景でAAを満たす濃度) */
  --accent-hover: #0B6F68;
  --accent-2: #C21E6F;      /* マゼンタ(ライト用濃度) */
  --border: rgba(37, 51, 53, 0.10);
  --border-strong: rgba(37, 51, 53, 0.20);
  --glow: none;
}
```

- コントラストは WCAG AA (本文 4.5:1) を満たすこと。#39C5BB はダーク背景でのみ本文級に使える。ライト背景では `#0F8F86` 系を使う。
- マゼンタ(`--accent-2`)は「差し色」。リンクや見出しの主役はティールに統一し、マゼンタはホバー・小さな装飾・強調点に限定する。
- 世界の遷移(カテゴリ切替)は `transition: background-color .4s ease, color .4s ease` 程度で滑らかに。

## 3. タイポグラフィ

`next/font/google` で読み込み、CSS変数に割り当てる。

| 役割 | フォント | 変数 |
|---|---|---|
| 欧文ディスプレイ(見出し・ラベル) | Space Grotesk | `--font-display` |
| 和文本文・見出し | Zen Maru Gothic (400/500/700/900) — 丸ゴシック。かわいさと可読性の両立 | `--font-body` |
| コード | JetBrains Mono | `--font-mono` |

**ベースサイズ**: `html { font-size: 112.5% }`(= 18px)。サイト全体の文字を一段大きく
読みやすくするための基準で、rem由来のサイズは全てこれに追従する。
**例外はMarkdown見出し(.markdown-body h1〜h4)**のみ: 元々十分大きいため、
rem値に 16/18 を掛けた補正値で従来の実寸(h1: 28〜40px / h2: 24px / h3: 20px / h4: 18px)を維持する。

**モバイル(767px以下)は`font-size: 106%`(≒17px)に一段下げる**(`@media (max-width: 767px)`で
ルートの`html { font-size }`を上書き)。一度に読める情報量を優先し、PC比で数%だけ縮小する。
rem基準の全サイズが単一のこのルールに追従するため、コンポーネント個別のブレークポイント指定は
不要。`clamp()`でvw成分を持つ見出し(Hero名前・ブログh1)はrem下限側のみこの縮小に追従する。

スケール(rem表記はルート18px基準):

- **Display** (ヒーローの名前等): `clamp(2.75rem, 7vw, 5rem)` / weight 700 / letter-spacing -0.02em
- **Section label** (参考サイトの "TOPICS" 相当): `0.75rem` / uppercase / tracking `0.25em` / `--accent` 色。英語ラベル(`BLOG`)+ 和文タイトルの2段構成。ブログのみ。
- **プロフィールのセクション見出し**(`SectionHeading`): 和文タイトルの右に英語名を同じ行で添える
  (`--font-display` / `--ink-faint` / 通常の大文字小文字)。全セクションの頭に大文字・字間広めの
  ラベルを積むと、見出しの階層より装飾が目立つ(いわゆるAI生成っぽい見た目の典型)ため。
  Hero の名前の上にもラベルを置かない。
- **h1** 記事タイトル: `clamp(1.75rem, 4vw, 2.5rem)` / 800
- **h2**: 1.5rem / 700、**h3**: 1.25rem / 700(ページ見出し用。Markdown内見出しは上記の補正値)
- 本文: 1rem / line-height 1.9(和文なので広め)。ブログ本文は `max-width: 42rem` 前後。

## 4. レイアウト・余白

- コンテナ: `max-w-6xl mx-auto px-4 md:px-8`。記事本文のみ `max-w-3xl`。
- セクション縦余白: `py-20 md:py-28`。詰めない。余白は世界観の一部。
- グリッド: ブログカード `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8`。プロダクトは1〜2カラムの大きめカード。
- 角丸: カード `rounded-2xl`、小要素(タグ・ボタン) `rounded-lg`、リンクカード `rounded-xl`。
- ヘッダー: sticky + 背景ぼかし(`backdrop-blur` + 半透明 `--bg`)。下辺 `--border` の1pxライン。

## 5. コンポーネント様式

### カード(共通)
- `bg-[--surface]` + `border: 1px solid var(--border)`。
- ホバー: `translateY(-2px)` + `border-color: var(--border-strong)` + (tech世界のみ) `box-shadow: var(--glow)`。`transition .25s ease`。
- 画像はカード上部に `aspect-video` で統一、`object-cover`。

### ブログカード
サムネイル / カテゴリ+日付(`--ink-faint`・mono小) / タイトル(2行clamp) / 概要(2行clamp・`--ink-muted`) / タグ。

外部記事(Qiita/Zenn等)のカードは同じ様式のまま: カテゴリ表示の代わりに
**出典バッジ**(ブランドカラーのドット + 出典名、Qiita=`--brand-qiita` / Zenn=`--brand-zenn` /
その他=`--accent-2`)、タイトル末尾に `↗`、リンクは新規タブ。ブランドカラーは
世界に依存しない `:root` トークンとして globals.css に定義する。

### プロダクトカード
大きめビジュアル + タイトル + 一文説明(`description`・`line-clamp-2`、ブログカードの概要と同じ
voice) + 技術スタックタグ + リンク。奇数偶数で画像左右を入れ替えるエディトリアル風でもよい。

データは`_products/*.md`(ブログの`_posts/*.md`と同じ構成、`src/lib/products.ts`が
`gray-matter`+`renderMarkdown()`で読む)。フロントマターは共有フォーマット
(`id`/`title`/`thumbnail`/`techStack`/`screenshots`/`description`(一文)/`urls`)のみとし、
旧`description`(長文)・`features`・`challenges`は撤廃、Markdown本文に自由記述として統合した
(見出しの立て方はプロダクトごとに任意。既存7件は`## 主な機能` / `## 工夫点・課題`の2見出しに
揃えている)。本文は`ProductDetailOverlay.tsx`が`.markdown-body`としてレンダリングする。
表示順はファイル名の数値プレフィックス(`01-`〜)で制御する。

### タグ
`rounded-lg` / `--surface` 上に `--border` / テキスト `--ink-muted`、`#` 接頭辞。ホバーで `--accent` 文字色。
(ブログのみ。プロフィールは下の「プロフィールの小要素」)

### プロフィールの小要素
枠付きのチップ・丸いアイコンボタン・ゴーストボタンを並べない。枠や背景のぼかしが情報より目立つため
(`profileStyles.ts`)。
- **自己紹介**(Hero): 名前と肩書きの下に紹介文の段落を置く。独立した About セクションは作らない
  (見出しだけが増えて、幕が上がった直後にもう一度自己紹介が始まるため)。
- **趣味**(Hero): 小さな「趣味」のラベル + 枠の無い文字の並び。区切りは `--accent-2` の `·`。
- **連絡先**(Hero): アイコン + ラベルの文字リンク(アイコンだけのボタンにしない)。
- **行き先のある操作**(「ブログを読む」「ブログへ」「詳しく見る」): `--accent` の文字 + `→`。
  ホバーの合図は下線の濃さの変化ひとつ。遷移するものは `<a>`、オーバーレイを開くものは `<button>`。
- **技術名**(プロダクト): `--font-mono` / `--ink-faint` の文字を `/` で区切る。
- **Tech Stack のカテゴリ**: 名前は `--font-display` の普通の小見出し。項目は罫線で区切った2列。
- **プロダクトカード**: ホバーは枠線の濃さだけ(浮き上がり・発光はしない)。

### 目次(TableOfContents)
記事ページ右サイドに置くvimライクな目次(参考: blakecrosley.comのターミナル風サイドバー)。
- レイアウト: xl以上のみ表示。記事コンテナを `max-w-6xl` に広げ、`grid-cols-[minmax(0,1fr)_17rem]` で
  本文(max-w-3xl)をやや左へ、右カラムに `sticky top-24` で追従させる。xl未満は従来の中央1カラム。
- 外観: カード様式(§5共通)。ヘッダーは mono で `$ index`(`$` は `--accent`)、フッターに
  `j` `k` のキーバッジ(`--surface-hover` 地 + `--border` 枠)。
- 項目: 最浅見出しレベルを親として2階層に正規化。親には mono の連番 `01`〜、子はインデントのみ。
  アクティブ項目は左2pxの `--accent` バー + `--accent` 10%背景 + `--accent` 文字。それ以外は
  `--ink-muted`、ホバーで `--surface-hover`。
- 挙動: スクロール連動ハイライト、`k`/`j` で次/前の見出しへジャンプ(入力欄フォーカス中・修飾キー
  押下時は無効)。クリックは素のアンカー遷移。reduced-motion では即時ジャンプ。フッターの
  ヒントは`↕ navigation`(英語表記で統一。ヘッダーの`$ index`・`sections`と揃えた)。

**xl未満はモバイル目次モーダル(`MobileToc.tsx`)に切り替わる**: 記事ヘッダー右上の
ハンバーガー(`FiMenu`)から開く、MobileNav.tsx(プロフィールページ)と同じポータル+開閉モーダル。
見出し一覧は`normalizeToc()`(このファイルからexport)を共有し、連番+インデントの見た目も
デスクトップ版と統一。スクロールスパイのハイライトは持たない(タップで該当見出しへ飛んで
即閉じるだけの単純な用途のため)。`<header>`の`backdrop-blur-md`が`position: fixed`の
包含ブロックを作る問題は同じなので、`createPortal(..., document.body)`も同様に必須。

### ブログヘッダー(BlogHeader) — list / article バリアント
一覧ページと記事ページで表示するナビゲーションが異なるため、`variant`propで分岐する。
- **list**(デフォルト、`(blog)/layout.tsx`が使用): タイトル「Yuzuのブログ」(`/`へのリンク) +
  右上「Profile」リンクのみ。「Blog」リンクは自分自身への遷移で無意味なため削除した。
- **article**(`blog/[slug]/page.tsx`が`toc`付きで直接描画): タイトルリンクのみ、ナビリンクは
  PC・モバイルとも一切出さない(記事内では不要と判断)。代わりに`toc`があれば右上に
  `MobileToc`のトリガーボタンを出す(xl以上ではデスクトップ目次が既にあるため`xl:hidden`)。

**Headerの描画位置に注意**: 記事ページのHeaderは`blog/layout.tsx`ではなく`[slug]/page.tsx`が
自前で描画する。目次データ(`toc`)はpage側の`renderPost()`でしか手に入らず、Next.jsのlayoutは
子pageが計算したpropsを受け取れない(逆方向の受け渡しができない)ため。`blog/layout.tsx`は
Footerのみのパススルーになっている。一覧ページ側(`(blog)/layout.tsx`)は従来通りlayoutが
Headerを描画する(こちらはpage側の動的データに依存しないため問題ない)。

### モバイルナビゲーション(MobileNav)
プロフィールページのモバイル(`md:hidden`)で右上のハンバーガーから開く、右からスライドインする
ドロワー。目次(TableOfContents)と同じターミナル様式に揃えている: ヘッダーは mono で
`$ index`(`$`は`--accent`)+ 閉じるボタン、各項目は mono の連番`01`〜+ラベル、フッターに
`esc` キーバッジ + `close`。パネルは`--surface`地の完全不透明(半透明だと背後のコンテンツと
文字が被って読めなくなるため)、背景(バックドロップ)はクリックで閉じる`bg-black/70`。
Escapeキーでも閉じる(`ProductDetailOverlay.tsx`と挙動を統一)。

同じ意匠のモバイル記事目次(`blog/MobileToc.tsx`)とは、トリガー・ポータル・バックドロップ・
ヘッダー・フッター・Escapeハンドラを`TerminalDrawer.tsx`として共通化している。両者の差は
リスト部(`NextLink`+連番 vs アンカー+連番/インデント)、アクセシブルネーム、ブレークポイント
(`md:hidden` vs `xl:hidden`)のみ。

**`document.body`へのポータル必須**: `<header>`に`backdrop-blur-md`(backdrop-filter)が
かかっており、これは`position: fixed`子要素の包含ブロックを作ってしまう。ドロワーを
`<header>`の子としてそのまま`fixed inset-0`しても、画面全体ではなく`<header>`自身の
高さ(数十px)に押し込められて表示が壊れる(=旧UIで「背景が透けて文字と被る」と
報告されていた不具合の実体もこれだった可能性が高い)。`createPortal`で`document.body`
直下に描画することでこの包含ブロック問題を回避している。

開閉アニメーションは開く時のみ(`--animate-drawer-in`: 右からslide-in 0.25s /
`--animate-backdrop-in`: fade-in 0.2s)。閉じる時は演出をつけずコンポーネント自体が
即座にunmountする: 閉じるボタンにe2eの可視性アサーションが直後に続くため、閉じるアニメーション
を残すとPlaywrightの可視性チェックとレースする。

### Markdown本文 (`.markdown-body`)
- 見出し・段落は §3 のスケールに従う。h2 は下辺に `--border` の細線。
- インラインコード: `--surface` 背景 + `--accent` 系文字。
- 引用: 左 3px `--accent-2` ボーダー + `--ink-muted`。
- **noteブロック** (`:::note info|warn|alert`): `rounded-xl` + 薄い背景 + 左アイコン。
  info=`--accent-2`系 / warn=amber系 / alert=red系。各色は透明度10%の背景 + 本体色ボーダー。
- **リンクカード**: 横並び(左: テキスト3段 = title/description/favicon+ドメイン、右: og:image `aspect-[1.91/1]` 高さ約100px)。`--border` 枠 + ホバーで `--border-strong`。装飾下線なし。
- コードブロック: shiki の `github-dark-default`(tech) / `github-light`(daily) をCSS変数切替。ファイル名ヘッダは上辺タブ風(mono・`--ink-muted`・`--surface` より一段濃い背景)。

## 6. モーション

- 入場: `opacity 0→1` の純フェード、`0.8s ease-out`。ファーストビュー外の要素は IntersectionObserver で発火させる。連続要素は 100ms ずつ stagger。位置は動かさない(transform併用時にチラつきの原因になったため)。fill-mode は必ず `both`: `forwards` だと stagger の待機中に素の状態が見えて二重発火に見える。
- ファーストビューの要素(プロフィールのHeroのアバター枠、ブログ一覧の先頭3枚のカード)は、SSRの時点から CSS アニメーション(`animate-fade-in`)を付けて出力し、JSを待たずにフェードインさせる(`FadeIn` / `BlogCard` の `eager`)。プロフィールのHeroのテキストは LCP 要素になるためフェードさせず SSR の時点から常に表示する(フェードがあると Lighthouse のシミュレーションで LCP が JS の実行完了まで遅れる)。イントロ中だけ JS が隠す(§7.1)。JS無効環境では `<noscript>` のスタイルで `[data-fade]` のフェードを無効化し、常に表示する。
- `prefers-reduced-motion: reduce` では全アニメーション無効化。
- ページ遷移やホバーで過剰な動きをつけない。「上品に、少しだけ」。

## 7. 3Dの舞台とアバター(プロフィール)

プロフィールはアバターが案内役になる構成。ページ全体の背後に**1枚だけ**全画面の canvas
(`StageCanvas.tsx`、`position: fixed; z-0`)を置き、VRMアバター1体・グリッドの床・浮遊する
キーキャップ(自作キーボードのモチーフ)・プロダクトのパネルを1つの three.js シーンで描く。
本文(`main`、`relative z-[1]`)はその手前に重なる。

- 実装: `src/components/stage/`。React 側は `StageProvider`(モード判定・イントロ判定・スロット登録)、
  `StageCanvas`(初期化と寿命)、`Curtain`(幕)、`StageSlot`(立ち位置の空箱)。three.js 側は
  `three/createStage.ts`(レンダラーとループ)、`three/director.ts`(演出の進行)、
  `three/avatarRig.ts`(VRM・クリップ・まばたき・頭の追従)、`three/cameraRig.ts`(構図)、
  `three/world.ts`(床・影・キーキャップ)、`three/productPanels.ts`。
- **立ち位置はDOMで決める**: 各セクションに `StageSlot`(`data-stage-slot`)を置き、レイアウトは
  Tailwind でレスポンシブに組む。舞台は毎フレームそのスロットの矩形を読み、アバターがスロットの
  中心・高さに収まるようカメラの距離を決め、**レンズシフト**(射影行列の skew)で画面上の位置を
  合わせる。カメラを回して寄せると体が斜めに歪み、スロットにも正確に合わないため。
- **アクティブなセクション**: 画面中央の水平線を含むセクションのスロット。切り替わるとアバターは
  ワールド内の次の立ち位置(奥へ蛇行する道筋、`STATIONS`)まで歩き、カメラが追従する。
  遠い場合は速度を上げて最大1.3秒で着く。スロットの無いセクション(モバイルの Products /
  Tech Stack)では舞台をフェードアウトし、次に見えた時は歩かせずその場に立たせる。
- **ルートモーションはコード側**: 立ち位置・向きは `AvatarRig.root` で動かす。クリップの hips の
  水平位置は読込時に先頭フレーム基準へずらす(収録時の立ち位置のずれが残ると、クロスフェードの
  たびに体が滑るため)。揺れ自体は消さない: 消すと腰が止まったまま脚だけが振れ、足が床を滑る。
  クリップは `public/models/*.vrma`、URL は `vrmAssets.ts` の `CLIP_URLS`。
- **足の接地**(`three/footLock.ts`): モーキャプの待機モーション(`loop_verse.vrma`)は、収録者と
  アバターの脚の長さ・比率の違いで足が床を横滑りする。待機モーションが主役の間だけ、2ボーンIKで
  足首の水平位置を接地点(留め始めてからの足の平均位置)に留める。hips の揺れ幅は半分にする
  (`HIPS_SWAY_SCALE`)。収録時の揺れ幅のままだと、揺れの端で脚が接地点まで届かず足が浮く。
- **再生し直しはフェードアウトしきってから**: まだ見えているクリップを頭に戻すと、姿勢が1フレームで
  飛ぶ(立ち位置に着いた瞬間、首がガクッとしていた原因)。
- **クリップのブレンド**: three.js の `crossFadeTo` ではなくウェイトを手動で補間し、合計で正規化する。
  合計が1未満だと three.js が不足分をバインドポーズ(Tポーズ)で埋め、演技を途中で切り替えた時に
  腕が一瞬広がるため。
- **頭の追従**: 毎フレーム、ミキサーの前に頭をレストへ戻してからポインタ分を乗算する。旧実装では
  頭のトラックを持たないクリップで乗算が積み重なり、頭が回り続けるバグがあった。視線
  (`vrm.lookAt`)は常にカメラへ向け、見ている人と目が合うようにする。
- **モード**: `live`(通常)/ `still`(`prefers-reduced-motion`。Hero のスロットに静止した
  アバターを1枚描くだけで、演技・幕・移動は無し)/ 無し(データセーバー・低速回線・WebGL 非対応・
  読込失敗・SSR/初回CSR。Hero は丸型のプロフィール画像、Products / Tech Stack は
  グリッド)。Hero はどのモードでも同じ高さの枠を使い、幕の下で切り替わってもレイアウトがずれない。判定はマウント後に行い、SSR と no-JS には常に静的な内容を出す。
- 品質: canvas は `aria-hidden` かつ `pointer-events: none`。DPR は 1.5 で頭打ち(全画面のため)。
  舞台を隠している間(スロットの無いセクション)は描画だけ止め、演出の進行(次のセクションの
  判定)は続ける。
  高さは `h-lvh` にして、モバイルのURLバーの出入りでカメラが揺れないようにする。
- 読み込みのタイミング: `StageCanvas` は `load` イベントの後にさらに `requestIdleCallback`
  (無いブラウザでは 200ms の `setTimeout`)を待ってから初期化する(`runWhenIdleAfterLoad.ts`)。
  three 一式のチャンクもこの待機の後に `import()` する。SPA 遷移で来た場合は `load` が発火済み
  なので、`document.readyState` を見てすぐアイドル待ちに進む。
- 取得は1回: `/models/*.vrm(a)` は `fetchVrmAssetBuffer`(`fetchVrmAsset.ts`)が URL ごとに
  `Promise<ArrayBuffer>` をメモ化する。進捗は**展開後のバイト数**で通知し、分母は
  `public/models/avatar.vrm` の実サイズ(`profile/page.tsx` がビルド時に読む)。本番は
  `content-encoding: br` で配信されるため、`Content-Length`(圧縮後)は分母に使えない。
- クリップの遅延読込: イントロに要るもの(`INTRO_CLIPS`)だけモデルと一緒に読む。Products 用
  (`PRODUCTS_CLIPS`、パネルのサムネイルも)と Tech Stack 用(`TECH_STACK_CLIPS`)は、その
  セクションが2画面以内に近づいてから読む。
- 通信状況による抑制: `navigator.connection` があり、`saveData` が true か `effectiveType` が
  `slow-2g` / `2g` / `3g` のときは 3D を一切読み込まない(`useVrmShowcaseConditions.ts` の
  `allow3d`)。API が無いブラウザ(Safari / Firefox)では通常どおり読み込む。DevTools の
  「Slow 4G」は Chromium では `3g` と判定される(読み込みタイミングの確認には「Fast 4G」を使う)。
- 転送時圧縮: 本番(Vercel)は `.vrm` も `content-encoding: br` で配信している(2026-11 確認)。
- 開発時のみ `window.__stage` に `pause()` / `advance(秒)` / `setTimeScale()` を生やす。遅い GPU
  (CI の swiftshader 等)では実時間のスクリーンショットが演出の狙ったタイミングに合わないため、
  時間を決め打ちで進めて構図やボーンの値を確認する。

### 7.1 幕(読込中の目隠し)とアバターの登場

幕は初回だけの演出ではなく、**アバターの準備ができるまでページを見せないための目隠し**。
`/profile` を開くたびに閉じた状態から始まり、準備ができたらアバター自身が下から押し上げる。
3D の準備を待つ間の仮表示(プロフィール画像)を見せないため、幕は SSR の HTML に含める。

- **見た目**: ミクのティールのベルベットにマゼンタの裾。中央のキーキャップ列「NOW LOADING」が
  読込の進捗に合わせて左から順に押される。
- **上げ方**(`IntroKind`、`StageProvider` が開いた瞬間に1回だけ決める):
  - `full`(セッションの初回・ページ先頭から開いた時): アバターはカメラの目の前でしゃがみ、両手で
    裾を支えた姿勢(`curtain-lift.vrma`)。手のボーンを画面へ投影した位置に毎フレーム裾を合わせ
    (`setHem`)、立ち上がりながら押し上げる。顔がカメラの近くで目が合い、前かがみで首を傾げて
    顔の横で小さく手を振る(`greet-near.vrma`、途中でウィンク。腕を伸ばして振ると寄りの画面から
    手がはみ出す)。背を向けて奥へ歩き(`walk.vrma`)、振り返って
    ピース(`v-sign.vrma`)。カメラがゆっくり寄りながら Hero のスロットの構図へ回り込み、Hero の
    文字がフェードインする(`director.ts` の `updateIntro()`)。
  - `lift`(2回目以降・アンカー付き・スクロール位置の復元): 今いるセクションの立ち位置で同じ
    クリップを演じて幕を押し上げる。スロットの枠内では手が画面上端まで届かないため、両手が頭上に
    来た時点(`LIFT_RELEASE_SEC`)で手放し、残りは幕自身が上がる。立ち位置の無いセクション
    (モバイルの Products / Tech Stack)で開いた時は、持ち上げる役がいないので幕自身が上がる。
  - reduced-motion(`still`): 演技はせず、準備ができたら幕を外す。
- **縦長の画面の寄り**(`full`): 横の画角が狭いため、幕を押し上げる両手と振る手の幅
  (`INTRO_HAND_SPAN`)が収まる距離まで引く。スマホでは顔のアップがデスクトップより控えめになる。
- **Hero の文字**: LCP 要素のため SSR では常に見える(幕に覆われていても LCP の候補になる)。
  `full` の間だけ JS が `html[data-stage-intro]` を付けて隠す(`globals.css`)。顔のクローズアップに
  文字が重ならないようにするため。最初の描画の時点で透明にすると LCP の候補から外れるため、
  SSR では付けない。
- **幕は読みたい人の邪魔をしない**: `pointer-events: none` でクリックは下のページへ素通しし、
  ヘッダー(z-40)は幕(z-30)より手前。ホイール・タッチ・キー・クリックのどれかで演出を打ち切り、
  幕を上げてアバターを現在のセクションに立たせる。`scroll` イベントでは打ち切らない(アンカーや
  スクロール位置の復元による自動スクロールでも発火するため)。
- **幕が上がらなくならないための逃げ道**:
  - 3D を使わない環境(データセーバー・低速回線・WebGL2 非対応)では、判定が済んだ時点で幕を DOM から外す。
  - 読込に失敗したら幕を上げる。JS 側でも25秒で幕だけ先に上げる。
  - JS が動かない時: `<noscript>` のスタイルで幕を消す(`profile/page.tsx`)。ハイドレーションや
    チャンクの取得に失敗した時は、`globals.css` の CSS アニメーションが25秒後に幕を上げる
    (JS が引き継いだら `data-held` を付けて止める)。

## 7.5 スクロール連動アバターショーケース(Tech Stack / Products)

lg以上(1024px)・舞台が `live` の場合のみ、Tech Stack と Products は `position: sticky` の
ピン区間を持つショーケースになる。それ以外(狭い画面・reduced-motion・3D を使わない環境・
SSR/初回CSR)は全件のグリッドを表示する。全カテゴリ・全プロダクトのカードは常に DOM に存在し、
opacity / translateY のみで表示を切り替える(内容の出し分けはしない)。

### Tech Stack

TechStack セクションは「左にアバター(`StageSlot id="tech"`)・右に1カテゴリのカード」の構成になり、
スクロールでカードとアバターの演技が連動する(`TechStackShowcase.tsx`)。

見出し(`SectionHeading`)とリード文は`TechStack.tsx`ではなく、フォールバック分岐(`TechStackBody.tsx`)
とショーケース分岐(`TechStackShowcase.tsx`)それぞれの内側で描画する。ショーケース側は
`position: sticky`の内側コンテナの中で見出しブロックを`shrink-0`、アバター/カード列を`flex-1`とする
縦積みflexにし、見出しが常に画面内に留まったままカードとアバターだけがpin区間中動く構成にしている
(見出しが通常フローに残り sticky の外側にあると、pinが始まった時点でスクロールと共に見出しが
画面外へ流れてしまうため)。見出しブロックの`pt-20`は他セクションの`scroll-mt-20`と同じ量で、
sticky headerの下に自然に着地させるためのもの。

- **スクロール数式**: 外側wrapperの高さ = `カテゴリ数 × 50vh + 100dvh`。`position: sticky; top: 0`
  の内側コンテナがピン留めされる区間(=`wrapper高さ - viewport高さ` = カテゴリ数×50vh)を
  `globalProgress`(0〜1)としてカテゴリ数に按分し、`categoryFloat = globalProgress × カテゴリ数`の
  整数部をカテゴリのインデックスとする。
- **カード切り替えとアバターの演技はスクラブではなくワンショットトリガー方式**(スクロール位置に
  クリップの時刻を同期させると、スクロール速度に演技の見え方が引きずられてキレイに再生できない)。
  `displayedIndex`が変化した瞬間だけ、(1) カードをCSSトランジションでクロスフェードし、
  (2) 舞台の `inputs.techToken` を増やす。舞台はカウンタの変化を見て
  `present-card.vrma`(体ごとカード側へターンしながら屈み込んで両手で掴み、持ち上げる)を
  頭から再生し直し、終わったら `tech-idle.vrma` に戻る。真偽値ではなくカウンタにしているのは、
  演技が終わる前に短時間で連続トリガーされても取りこぼさず都度頭から再生し直すため。
  カテゴリ境界ちょうどでの往復スクロールによる連打を防ぐため、`displayedIndex`の確定に
  ヒステリシス(`BOUNDARY_HYSTERESIS`)を持たせている。逆方向にスクロールした場合も同じ演技を
  順再生する。onset のクロスフェードはほぼ即時(0.04秒)、再生速度は3倍
  (`PULSE_TIME_SCALE`)。onset を長くすると演技が中立のまま留まり「動かない間」に見えるため。
- `present-card.vrma` の冒頭の中立立ち保持はアセット側で[0,0.35]→[0,0.06]に圧縮済み
  (t=0 は中立のまま残すので idle からのクロスフェードは綺麗なまま)。

### Products

「左にアバター(`StageSlot id="products"`)・右に1件ずつのプロダクトカード」の構成
(`ProductsShowcase.tsx`)。1件あたり 70vh のピン区間を割り当て、表示中の番号を
`inputs.productStep` で舞台へ渡す。番号が変わるたびに:

1. 前のパネルを棚へ返し、アバターは背後の棚(小さなサムネイルのパネルが並ぶ)へ振り向く。
2. パネルが弧を描いて手元へ飛んでくる(`carry-hold.vrma`)。
3. カメラへ向き直り、差し出す演技(`present-push.vrma`)の途中でパネルを手放す。パネルはカードの
   上部にある透明な枠(`inputs.productDock`)へ飛び、枠にぴったり収まる。枠の矩形はカメラ前方
   1.3m の平面へ逆投影して求める(`CameraRig.rectToWorld`)。

- パネルは装飾。カードの「詳しく見る」ボタン(DOM)が詳細オーバーレイを開く。表示中以外の
  カードは `aria-hidden`、ボタンは `tabIndex=-1`。
- 棚は Products にいる間と向かっている間だけ表示する(他のセクションの背景でサムネイルが
  ちらつくと、手前のテキストの邪魔になる)。
- `ProductDetailOverlay` は `createPortal` で `body` 直下に出す。`main` が z-index を持つため、
  その内側では z-1000 でもヘッダーより下に閉じ込められる。

- **VRMAの符号に注意**: `~/.claude/skills/vrma-create/reference.md` の規約(右腕を下ろす =
  `rightUpperArm` Z=+70 等)は、このアバターでも腕を下ろした姿勢については実データ
  (`present-card.vrma`)と一致している。大きな振れ幅のモーションを作る際は、目視ではなく
  `window.__stage` 経由で手のボーンのワールド座標をダンプして向きを確かめる(chest/spine/head の
  X は反転せず、+で前屈)。

## 7.6 区切りのよい位置で止まるスクロール(プロフィール)

**セクションの境目が画面の途中に見えている位置では止めない**(`ScrollGlide.tsx`)。2つのセクションに
またがった中途半端な画面は、どちらも読みにくいため。止まり位置は `data-scroll-stop` で示す。

- `"section"`: セクションの先頭。ショーケースのある Products / Tech Stack は、ピンの始まり
  (ショーケースの外枠)をセクションの先頭として扱う。
- `"step"`: ピン区間の中の各ステップ(`ScrollStopMarkers.tsx`)。帯の中央に置く。境界には
  切り替えのヒステリシスがあり、そこに止まるとカードが行き来して見える。

スクロールが止まった時の送り先:

- **境目が画面の途中に見えている**: 下へ進んでいたら次のセクションの先頭へ。上へ戻っていたら
  前のセクションの終わりが画面の下端に来る位置へ(前のセクションが画面より短ければその先頭、
  ピン区間なら最後のステップ)。
- **境目が見えていない**(長いセクションやピン区間の途中): 進む向きの止まり位置が画面高さの
  30%以内にある時だけ送る。それ以外はその場で読めるので送らない。

- **CSS Scroll Snap は使わない**: 止まり位置の間隔が画面1枚分ほどあると、Chrome の `proximity` は
  マウスホイールの1刻みごとに直前の止まり位置へ引き戻す(300px 回しても戻された)。細かく
  スクロールするマウスでは先へ進めない。ここでは常にスクロールしていた向きへ送る。
- **ユーザーの操作が優先**: 送っている途中のホイール・タッチ・キー・ポインタ操作で送りをやめる。
  スクロールバーを掴んでいる間は送らない。
- **位置**: 各セクションの `scroll-mt-20`(sticky header の下に着地させる余白)を差し引いた位置に送る。
  ヘッダーに隠れている境目は「見えている」に数えない。
- **`prefers-reduced-motion: reduce` では送らない**。Footer は止まり位置にしない(最後まで自由に読み切れるように)。
- `scrollend` の無いブラウザ(Safari)は、最後の `scroll` から160ms で止まったとみなす。

## 7.7 アバターの立ち位置(セクションごとの演技)

| セクション | スロット | 構図 | 着いた時の演技 |
|---|---|---|---|
| Hero | 右カラム(モバイルは文字の下) | 頭〜膝 | イントロ後はピース → `loop_verse.vrma` |
| Products | lg 以上のショーケースのみ | 頭〜腿 | §7.5 の手渡し |
| Tech Stack | lg 以上のショーケースのみ | 頭〜腿 | `tech-idle` + カテゴリごとに `present-card` |
| Outro | 文字の右(モバイルは下) | 全身 | 手を振って見送る |

- Outro は `live` の時だけ描画する(静的な表示では不要な余白になるため)。
- ワールド内の立ち位置は奥(-Z)へ蛇行して並ぶ。カメラの方位を立ち位置ごとに少し変えて、
  移動したことが床のグリッドの流れで分かるようにしている。キーキャップは道筋とカメラ位置の
  まわりを避けて配置する(レンズの直前に来ると画面いっぱいのぼやけた塊になるため)。

## 8. 禁止事項

- 生HEX・任意値のアドホック指定(トークンを経由する)
- 世界(tech/daily)ごとの三項演算子での色分岐(`data-world` + CSS変数で解決する)
- ブログ本文ページへのクライアントJS追加(共有ボタン等の既存最小限を除く)
- CDN読み込み(フォント含めすべてセルフホスト/next/font)
