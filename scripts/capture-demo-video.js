#!/usr/bin/env node
// Capture a ~25-second demo walkthrough as WebM video.
// Run: node scripts/capture-demo-video.js
// Output: docs/demo.webm (linked from README and marketplace)
//
// To convert to gif (requires ffmpeg):
//   ffmpeg -i docs/demo.webm -vf "fps=15,scale=1024:-1:flags=lanczos" -loop 0 docs/demo.gif

import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const REPO = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(REPO, 'docs');
const VIDEO_DIR = path.join(REPO, '.codepr', 'demo-video');
const PORT = 7881;
const HOST = `http://localhost:${PORT}`;

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.rmSync(VIDEO_DIR, { recursive: true, force: true });
fs.mkdirSync(VIDEO_DIR, { recursive: true });

function startDashboard() {
  return new Promise((resolve, reject) => {
    const server = spawn(process.execPath, [path.join(REPO, 'src/dashboard/server.js')], {
      cwd: REPO,
      env: { ...process.env, CODEPR_PORT: String(PORT), CODEPR_REPO: REPO },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    server.stderr.on('data', d => process.stderr.write('[dashboard:err] ' + d));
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

async function main() {
  console.log('🚀 starting dashboard');
  const server = await startDashboard();
  console.log('🌐 launching browser with video recording');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 720 } }
  });
  const page = await ctx.newPage();

  try {
    // 1. Open dashboard, requirements view
    await page.goto(HOST + '/');
    await page.waitForSelector('.brand');
    await page.waitForTimeout(1500);

    // 2. Click on first requirement card
    await page.locator('.req-card').first().click();
    await page.waitForTimeout(1500);

    // 3. Switch to audit tab
    await page.locator('.tab[data-tab="audit"]').click();
    await page.waitForTimeout(2000);

    // 4. Switch to overview view
    await page.locator('.navtab[data-view="overview"]').click();
    await page.waitForFunction(() => {
      const c = document.querySelector('#projectBurnupCanvas');
      return c && c.width > 0;
    }, null, { timeout: 8000 });
    await page.waitForTimeout(2500);

    // 5. Toggle to English
    await page.locator('.lang-btn[data-lang="en"]').click();
    await page.waitForTimeout(1800);

    // 6. Toggle to light theme
    await page.locator('.theme-btn[data-theme="light"]').click();
    await page.waitForTimeout(2200);

    // 7. Toggle back to zh + dark for ending
    await page.locator('.lang-btn[data-lang="zh"]').click();
    await page.locator('.theme-btn[data-theme="dark"]').click();
    await page.waitForTimeout(1800);

    // 8. Open project HTML report
    const projHtml = path.join(REPO, '.codepr/reports/index.html');
    if (fs.existsSync(projHtml)) {
      await page.goto('file://' + projHtml.replace(/\\/g, '/'));
      await page.waitForSelector('h1');
      await page.waitForTimeout(3000); // mermaid + chart load
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.waitForTimeout(2000);
    }

    console.log('✓ scripted flow complete');
  } finally {
    await ctx.close();
    await browser.close();
    server.kill();
  }

  // Move the recorded video to docs/demo.webm
  const files = fs.readdirSync(VIDEO_DIR).filter(f => f.endsWith('.webm'));
  if (files.length) {
    const src = path.join(VIDEO_DIR, files[0]);
    const dst = path.join(OUT_DIR, 'demo.webm');
    fs.copyFileSync(src, dst);
    const kb = Math.round(fs.statSync(dst).size / 1024);
    console.log(`\n✅ saved ${dst}  (${kb} KB)`);
    console.log('\nTo convert to gif (optional, needs ffmpeg):');
    console.log('  ffmpeg -i docs/demo.webm -vf "fps=15,scale=1024:-1:flags=lanczos" -loop 0 docs/demo.gif');
  } else {
    console.log('⚠️  no video file found in ' + VIDEO_DIR);
  }
}

main().catch(e => {
  console.error('❌', e);
  process.exit(1);
});
