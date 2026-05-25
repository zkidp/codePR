#!/usr/bin/env node
// Capture marketplace-quality screenshots of the dashboard and HTML reports.
// Run: node scripts/capture-screenshots.js
//
// Prereqs (already set up in dev env):
//   - .codepr/ populated (run `node bin/codepr.js seed-real` if empty)
//   - .codepr/reports/ generated (run `node bin/codepr.js report --all` if missing)
//   - @playwright/test installed + chromium browser

import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const REPO = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(REPO, 'docs', 'screenshots');
const PORT = 7880;
const HOST = `http://localhost:${PORT}`;

fs.mkdirSync(OUT_DIR, { recursive: true });

function startDashboard() {
  return new Promise((resolve, reject) => {
    const server = spawn(process.execPath, [path.join(REPO, 'src/dashboard/server.js')], {
      cwd: REPO,
      env: { ...process.env, CODEPR_PORT: String(PORT), CODEPR_REPO: REPO },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    server.stdout.on('data', d => process.stderr.write('[dashboard] ' + d));
    server.stderr.on('data', d => process.stderr.write('[dashboard:err] ' + d));
    // Poll until ready
    const start = Date.now();
    const tick = () => {
      http.get(HOST, () => resolve(server))
        .on('error', () => {
          if (Date.now() - start > 10_000) reject(new Error('dashboard timeout'));
          else setTimeout(tick, 200);
        });
    };
    tick();
  });
}

async function shot(page, file, opts = {}) {
  const target = path.join(OUT_DIR, file);
  await page.screenshot({ path: target, fullPage: opts.fullPage ?? false });
  const kb = Math.round(fs.statSync(target).size / 1024);
  console.log(`  ✓ ${file}  (${kb} KB)`);
}

async function main() {
  console.log('🚀 starting dashboard on', HOST);
  const server = await startDashboard();
  console.log('🌐 launching browser');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  try {
    console.log('\n📸 dashboard — overview (zh / dark, default)');
    await page.goto(HOST + '/');
    await page.waitForSelector('.brand', { state: 'visible' });
    await page.locator('.navtab[data-view="overview"]').click();
    await page.waitForFunction(() => {
      const c = document.querySelector('#projectBurnupCanvas');
      return c && c.width > 0;
    }, null, { timeout: 8000 });
    await page.waitForTimeout(800); // allow charts to settle
    await shot(page, '01-dashboard-overview-dark.png');

    console.log('\n📸 dashboard — overview (en / light)');
    await page.locator('.lang-btn[data-lang="en"]').click();
    await page.locator('.theme-btn[data-theme="light"]').click();
    await page.waitForTimeout(800);
    await shot(page, '02-dashboard-overview-light-en.png');

    console.log('\n📸 dashboard — requirement detail with audit tab');
    // Back to dark + zh
    await page.locator('.lang-btn[data-lang="zh"]').click();
    await page.locator('.theme-btn[data-theme="dark"]').click();
    await page.locator('.navtab[data-view="reqs"]').click();
    await page.waitForSelector('.req-card');
    await page.locator('.req-card').first().click();
    await page.waitForSelector('.tab[data-tab="audit"]');
    await page.locator('.tab[data-tab="audit"]').click();
    await page.waitForTimeout(800);
    await shot(page, '03-dashboard-req-detail-audit.png', { fullPage: true });

    // Single-req HTML report (from .codepr/reports/req-001.html)
    const reqHtml = path.join(REPO, '.codepr/reports/req-001.html');
    if (fs.existsSync(reqHtml)) {
      console.log('\n📸 HTML report — single requirement (hero)');
      await page.setViewportSize({ width: 1440, height: 1100 });
      await page.goto('file://' + reqHtml.replace(/\\/g, '/'));
      await page.waitForSelector('h1', { state: 'visible' });
      await page.waitForTimeout(2500); // mermaid + Chart.js init
      await shot(page, '04-report-single-req.png');

      console.log('\n📸 HTML report — single requirement (audit + chart)');
      await page.evaluate(() => window.scrollTo(0, 1100));
      await page.waitForTimeout(500);
      await shot(page, '05-report-single-req-audit.png');
    } else {
      console.log('⚠️ .codepr/reports/req-001.html missing — skipping single-req screenshot');
    }

    // Project HTML report
    const projHtml = path.join(REPO, '.codepr/reports/index.html');
    if (fs.existsSync(projHtml)) {
      console.log('\n📸 HTML report — project level (hero)');
      await page.setViewportSize({ width: 1440, height: 1100 });
      await page.goto('file://' + projHtml.replace(/\\/g, '/'));
      await page.waitForSelector('h1', { state: 'visible' });
      await page.waitForTimeout(3000);
      await shot(page, '06-report-project.png');

      console.log('\n📸 HTML report — project burnup chart');
      await page.evaluate(() => window.scrollTo(0, 800));
      await page.waitForTimeout(500);
      await shot(page, '07-report-project-burnup.png');
    } else {
      console.log('⚠️ .codepr/reports/index.html missing — skipping project screenshots');
    }

  } finally {
    await browser.close();
    server.kill();
  }
  console.log('\n✅ all screenshots saved to', OUT_DIR);
}

main().catch(e => {
  console.error('❌', e);
  process.exit(1);
});
