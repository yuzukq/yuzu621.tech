import { test, expect, type Page } from '@playwright/test';

// 幕は 3D の読込を待つ間だけ降りる演出。読みたい人の邪魔をしないことを検証する

const curtain = (page: Page) => page.locator('.curtain');

// 幕は WebGL2 が無い環境では降ろさない(3Dで引き継げないため)
async function skipWithoutWebGL(page: Page) {
  const hasWebGL = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  test.skip(!hasWebGL, 'WebGL2 が使えない環境では幕を降ろさない');
}

test.describe('ロード中の幕', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('初回の訪問では幕が降り、読込の進捗を表示する', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);

    await expect(curtain(page)).toHaveCount(1);
    await expect(curtain(page)).toHaveAttribute('role', 'status');
    await expect(curtain(page)).toContainText('%');
    await expect(page.locator('html')).toHaveAttribute('data-stage-intro', 'playing');
  });

  test('スクロールすると幕が上がり、Heroの文字が戻る', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);
    await expect(curtain(page)).toHaveCount(1);

    await page.mouse.wheel(0, 600);

    await expect(curtain(page)).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-stage-intro');
  });

  test('幕の上からでもヘッダーのリンクを押せる', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);
    await expect(curtain(page)).toHaveCount(1);

    await page.getByRole('link', { name: 'Tech Stack' }).click();

    await expect(page.locator('#tech-stack').getByRole('heading').first()).toBeInViewport();
    await expect(curtain(page)).toHaveCount(0);
  });

  test('同じセッションで再訪問した時は幕を降ろさない', async ({ page }) => {
    await page.goto('/profile');
    await skipWithoutWebGL(page);
    await expect(curtain(page)).toHaveCount(1);

    await page.reload();
    // 判定はハイドレーション後に行われるため、少し待ってから存在しないことを確かめる
    await page.waitForLoadState('load');
    await page.waitForTimeout(1000);
    await expect(curtain(page)).toHaveCount(0);
  });

  test('アンカー付きで開いた時は幕を降ろさない', async ({ page }) => {
    await page.goto('/profile#products');
    await page.waitForLoadState('load');
    await page.waitForTimeout(1000);

    await expect(curtain(page)).toHaveCount(0);
  });

  test('prefers-reduced-motion では幕を降ろさない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/profile');
    await page.waitForLoadState('load');
    await page.waitForTimeout(1000);

    await expect(curtain(page)).toHaveCount(0);
  });

  test('幕はSSRのHTMLに含まれない(JS無しでファーストビューを隠さない)', async ({ request }) => {
    const html = await (await request.get('/profile')).text();

    expect(html).not.toContain('curtain');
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
