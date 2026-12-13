// Fetches a file from a public Naver MYBOX share folder (no login) and leaves the
// inner archive unpacked.  Usage: node fetch-share.mjs <share-url> <out-dir>
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const [url, outDir] = process.argv.slice(2);
if (!url || !outDir) { console.error('usage: fetch-share.mjs <share-url> <out-dir>'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true });
const page = await ctx.newPage();
await page.goto(url, { waitUntil: 'networkidle', timeout: 120000 });

// select every file, then use the toolbar download button
const selectAll = page.locator('input[type=checkbox]').first();
if (await selectAll.count()) await selectAll.check({ force: true });
await page.waitForTimeout(1500);

const btn = page.getByRole('button', { name: /내려받기/ }).first();
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 600000 }),
  btn.click(),
]);

const zipPath = path.join(outDir, 'share.zip');
await download.saveAs(zipPath);
console.log('downloaded', zipPath, fs.statSync(zipPath).size);
await browser.close();

// unpack: MYBOX delivers a zip that holds the shared file(s)
const { execFileSync } = await import('child_process');
try {
  execFileSync('unzip', ['-o', '-q', zipPath, '-d', outDir], { stdio: 'inherit' });
} catch (e) {
  console.log('unzip failed, leaving zip in place');
}
for (const f of fs.readdirSync(outDir)) console.log('entry', f, fs.statSync(path.join(outDir, f)).size);
