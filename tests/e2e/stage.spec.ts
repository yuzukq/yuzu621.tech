import { test, expect, type Page } from '@playwright/test';

// 幕はアバターの準備ができるまでページを覆う目隠し。読みたい人の邪魔をしないことと、
// 上がらなくならないことを検証する

const curtain = (page: Page) => page.locator('.curtain');

// WebGL2 が無い環境ではアバターが出ないので、幕はすぐに外れる
async function skipWithoutWebGL(page: Page) {
  const hasWebGL = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  test.skip(!hasWebGL, 'WebGL2 が使えない環境では幕がすぐに外れる');
}

test.describe('ロード中の幕', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('初回の訪問では幕が閉じた状態で表示され、読込の進捗を表示する', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);

    await expect(curtain(page)).toHaveCount(1);
    await expect(curtain(page)).toHaveAttribute('role', 'status');
    await expect(curtain(page)).toContainText('読み込み中');
    await expect(curtain(page)).toContainText('%');
    await expect(page.locator('html')).toHaveAttribute('data-stage-intro', 'playing');
  });

  test('ホイールを回すと幕が上がり、Heroの文字が戻る', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);
    await expect(curtain(page)).toHaveCount(1);

    await page.mouse.wheel(0, 600);

    await expect(curtain(page)).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-stage-intro');
  });

  test('幕が下りている間はヘッダーが透明になり、幕が上がると元に戻る', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);
    await expect(curtain(page)).toHaveCount(1);
    const header = page.locator('[data-profile-header]');
    const background = () => header.evaluate((el) => getComputedStyle(el).backgroundColor);

    expect(await background()).toBe('rgba(0, 0, 0, 0)');

    await page.mouse.wheel(0, 600);
    await expect(curtain(page)).toHaveCount(0);
    await expect.poll(background).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('幕の上からでもヘッダーのリンクを押せる', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);
    await expect(curtain(page)).toHaveCount(1);

    await page.getByRole('link', { name: 'Tech Stack' }).click();

    await expect(page.locator('#tech-stack').getByRole('heading').first()).toBeInViewport();
    await expect(curtain(page)).toHaveCount(0);
  });

  test('同じセッションで再訪問した時も幕で覆うが、Heroの文字は隠さない', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);
    await expect(curtain(page)).toHaveCount(1);

    await page.reload();
    await page.waitForLoadState('load');

    await expect(curtain(page)).toHaveCount(1);
    await expect(page.locator('html')).not.toHaveAttribute('data-stage-intro');
  });

  test('アンカー付きで開いた時は、アンカー先の位置のまま幕で覆う', async ({ page }) => {
    await page.goto('/profile#products');
    await skipWithoutWebGL(page);
    await page.waitForLoadState('load');

    await expect(curtain(page)).toHaveCount(1);
    await expect(page.locator('html')).not.toHaveAttribute('data-stage-intro');
    await expect(page.locator('#products').getByRole('heading').first()).toBeInViewport();
  });

  test('prefers-reduced-motion では演技をせず、準備ができたら幕を外す', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/profile');
    await skipWithoutWebGL(page);

    await expect(page.locator('html')).not.toHaveAttribute('data-stage-intro');
    await expect(curtain(page)).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator('canvas[data-stage]')).toHaveCount(1);
  });

  test('JSが動かない時は幕を出さず、Heroがそのまま見える', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await page.goto('/profile');

    await expect(curtain(page)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Yuzu' })).toBeVisible();
    await context.close();
  });

  test('幕はSSRのHTMLに含まれる(仮表示が先に見えないようにする)', async ({ request }) => {
    const html = await (await request.get('/profile')).text();

    expect(html).toContain('class="curtain ');
    expect(html).not.toContain('data-stage-intro');
  });
});

test.describe('Products: アバターが手渡すショーケース', () => {
  test('lg以上・motion-okなら1件ずつのショーケースになり、全プロダクトがDOM上に存在する', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/profile');

    const products = page.locator('#products');
    await expect(products.locator('[data-products-showcase]')).toHaveCount(1);
    const count = await products.locator('article').count();
    expect(count).toBeGreaterThan(1);
    // 表示中以外のカードは aria-hidden のため、ロールではなく要素で数える
    await expect(products.locator('button', { hasText: '詳しく見る' })).toHaveCount(count);
  });

  test('lg未満ではカードのグリッドになる', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await page.goto('/profile');

    await expect(page.locator('#products [data-products-showcase]')).toHaveCount(0);
    await expect(page.locator('#products button').first()).toBeVisible();
  });
});

test.describe('Keyboard: 自作キーボードの組み立て', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('自作キーボードはセクションに着くと組み上がって両手に渡り、離れるとポリゴンになって消える', async ({ page }) => {
    // 1フレームの進みは0.1秒で頭打ちなので、CIのソフトウェア描画では演出の時間が実時間より遅れる
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/profile#keyboard');
    await skipWithoutWebGL(page);
    const slot = page.locator('[data-stage-slot="keyboard"]');

    await expect(slot).toHaveAttribute('data-keyboard', 'assembling', { timeout: 30_000 });
    await expect(slot).toHaveAttribute('data-keyboard', 'held', { timeout: 60_000 });

    await page.locator('#tech-stack').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(slot).toHaveAttribute('data-keyboard', 'hidden', { timeout: 20_000 });
  });
});

test.describe('3D空間: 区画の起動', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('アバターが着いた区画から起動し、離れても点いたままになる', async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/profile#keyboard');
    await skipWithoutWebGL(page);
    const canvas = page.locator('canvas[data-boot]');

    await expect(canvas).toHaveAttribute('data-boot', 'keyboard', { timeout: 30_000 });

    await page.locator('#products').evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await expect(canvas).toHaveAttribute('data-boot', 'keyboard products', { timeout: 20_000 });
  });

  test('prefers-reduced-motionでは、最初から全区画が起動した姿で表示される', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/profile');
    await skipWithoutWebGL(page);

    await expect(page.locator('canvas[data-boot]')).toHaveAttribute('data-boot', 'hero keyboard products tech outro', {
      timeout: 30_000,
    });
  });
});
