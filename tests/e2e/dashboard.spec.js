import { test, expect } from '@playwright/test';

// E2E: verify the dashboard works in a real browser.
// Requires `.codepr/` to be populated — CI seeds it via seed-real; locally,
// run `node bin/codepr.js seed-real` (or any req add) once before running.

test.describe('codeForesight dashboard', () => {
  test('loads index, settings API responds, header is visible', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/codeForesight/i);
    await expect(page.locator('.brand')).toBeVisible();
    // Top control buttons should be present
    await expect(page.locator('.lang-btn[data-lang="zh"]')).toBeVisible();
    await expect(page.locator('.lang-btn[data-lang="en"]')).toBeVisible();
    await expect(page.locator('.theme-btn[data-theme="dark"]')).toBeVisible();
    await expect(page.locator('.theme-btn[data-theme="light"]')).toBeVisible();
  });

  test('Requirements / Overview tabs toggle visibility of their views', async ({ page }) => {
    await page.goto('/');
    // Default view = reqs
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('#overview')).toBeHidden();

    // Click Overview tab
    await page.locator('.navtab[data-view="overview"]').click();
    await expect(page.locator('#overview')).toBeVisible();
    await expect(page.locator('main')).toBeHidden();

    // Switch back
    await page.locator('.navtab[data-view="reqs"]').click();
    await expect(page.locator('main')).toBeVisible();
  });

  test('Overview shows 4 chart canvases', async ({ page }) => {
    await page.goto('/');
    await page.locator('.navtab[data-view="overview"]').click();

    // Give the charts a moment to initialize (poll fetch + Chart.js init)
    await expect(page.locator('#projectBurnupCanvas')).toBeVisible();
    await expect(page.locator('#cfdCanvas')).toBeVisible();
    await expect(page.locator('#calibrationCanvas')).toBeVisible();
    await expect(page.locator('#ganttCanvas')).toBeVisible();

    // The Chart.js setup should set canvas width > 0 once data is loaded
    await page.waitForFunction(() => {
      const c = document.querySelector('#projectBurnupCanvas');
      return c && c.width > 0;
    }, null, { timeout: 8000 });
  });

  test('Language toggle (中/EN) updates visible text live', async ({ page }) => {
    await page.goto('/');

    // Default is zh (per CODEFORESIGHT_LANG=en in CI, or zh fallback)
    // Click EN and verify Overview nav label switches
    await page.locator('.lang-btn[data-lang="en"]').click();
    await page.locator('.lang-btn[data-lang="en"]').waitFor({ state: 'visible' });
    const overviewLabelEn = await page.locator('.navtab[data-view="overview"]').textContent();
    expect(overviewLabelEn).toMatch(/Overview/i);

    // Now switch to zh
    await page.locator('.lang-btn[data-lang="zh"]').click();
    const overviewLabelZh = await page.locator('.navtab[data-view="overview"]').textContent();
    expect(overviewLabelZh).toMatch(/总览/);
  });

  test('Theme toggle flips data-theme on <html>', async ({ page }) => {
    await page.goto('/');

    // Click light
    await page.locator('.theme-btn[data-theme="light"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Click dark
    await page.locator('.theme-btn[data-theme="dark"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('Settings API endpoint returns lang + theme + locales', async ({ request }) => {
    const res = await request.get('/api/settings');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty('lang');
    expect(body).toHaveProperty('theme');
    expect(body.locales).toHaveProperty('en');
    expect(body.locales).toHaveProperty('zh');
    // ~190 keys baseline; assert generous lower bound
    expect(Object.keys(body.locales.en).length).toBeGreaterThan(100);
    expect(Object.keys(body.locales.zh).length).toBeGreaterThan(100);
  });

  test('All 5 chart APIs return valid JSON', async ({ request }) => {
    for (const path of ['project-burnup', 'cfd', 'calibration', 'gantt']) {
      const res = await request.get(`/api/charts/${path}`);
      expect(res.status(), path).toBe(200);
      const body = await res.json();
      expect(body, path).toBeTruthy();
    }
  });

  test('SSE /api/events stream sends hello on connect', async ({ page }) => {
    await page.goto('/');
    const helloEvent = await page.evaluate(() => new Promise((resolve, reject) => {
      const es = new EventSource('/api/events');
      const timer = setTimeout(() => { es.close(); reject(new Error('no hello within 5s')); }, 5000);
      es.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === 'hello') {
            clearTimeout(timer); es.close(); resolve(msg);
          }
        } catch {}
      };
      es.onerror = () => { clearTimeout(timer); es.close(); reject(new Error('sse error')); };
    }));
    expect(helloEvent.type).toBe('hello');
    expect(helloEvent.ts).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
