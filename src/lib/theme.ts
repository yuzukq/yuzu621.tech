export type World = "tech" | "daily"

export const THEME_STORAGE_KEY = "theme-preference"

export function isWorld(value: unknown): value is World {
  return value === "tech" || value === "daily"
}

// 「明示保存 > ページ既定」優先順位の唯一の実装。WorldSyncはこれを呼ぶ
export function resolveWorld(stored: unknown, pageDefault: World): World {
  if (isWorld(stored)) return stored
  return pageDefault
}

// <head>直後に同期実行する初期化スクリプト本体。明示保存したテーマをハードロード時の
// ペイント前に適用し、「デフォルトの世界で一瞬表示されてから切り替わる」ちらつきを防ぐ。
// プロフィールは3D空間の背景と揃えるためダーク(tech)固定で、保存したテーマを使わない。
// SPA遷移では再実行されないため、CSR側の追従はThemeSync/WorldSyncが担う
export const THEME_INIT_SCRIPT = `(function(){try{
if(location.pathname==='/profile'||location.pathname.indexOf('/profile/')===0)return;
var KEY=${JSON.stringify(THEME_STORAGE_KEY)};
var stored=localStorage.getItem(KEY);
if(stored==='tech'||stored==='daily')document.documentElement.dataset.world=stored;
}catch(e){}})();`

// ブログ一覧・記事ページ用。resolveWorld(stored, defaultWorld)と等価(変更時は
// 両方を同期させること)。カテゴリ(=そのページのworld既定値)はビルド時/
// リクエスト時にサーバー側で確定しているため、ページごとに具体値を埋め込んだ
// 専用initスクリプトを先頭に置く。ルート直下のTHEME_INIT_SCRIPTだけでは
// URLからカテゴリを判別できず(記事スラッグからは分からない)、保存設定が
// 無い読者に「一瞬techで出てから正しい世界へ切り替わる」ちらつきが出るため
export function buildWorldPrePaintScript(defaultWorld: World): string {
  return `(function(){try{
var KEY=${JSON.stringify(THEME_STORAGE_KEY)};
var stored=localStorage.getItem(KEY);
document.documentElement.dataset.world=(stored==='tech'||stored==='daily')?stored:${JSON.stringify(defaultWorld)};
}catch(e){}})();`
}
