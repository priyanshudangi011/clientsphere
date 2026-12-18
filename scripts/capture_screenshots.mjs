import { chromium } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const PASSWORD = process.env.SEED_DEFAULT_PASSWORD || 'ClientSphere#2026!Demo';
const OUT_DIR = path.resolve('docs/screenshots');

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: path.join(OUT_DIR, '01_landing_desktop.png'), fullPage: false });

  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type="email"]', 'rep.alex@vanguard-crm.example');
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard', { timeout: 20_000 });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT_DIR, '02_dashboard_desktop.png'), fullPage: false });

  await page.goto(`${BASE_URL}/opportunities/pipeline`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT_DIR, '03_pipeline_kanban_desktop.png'), fullPage: false });

  await page.goto(`${BASE_URL}/assistant`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT_DIR, '04_ai_assistant_desktop.png'), fullPage: false });

  // Admin view
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type="email"]', 'admin.devon@vanguard-crm.example');
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard', { timeout: 20_000 });
  await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT_DIR, '05_admin_observability_desktop.png'), fullPage: false });

  // Mobile layout check
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mPage = await mobileCtx.newPage();
  await mPage.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  await mPage.fill('input[type="email"]', 'manager.elena@vanguard-crm.example');
  await mPage.fill('input[type="password"]', PASSWORD);
  await mPage.click('button[type="submit"]');
  await mPage.waitForURL('**/dashboard', { timeout: 20_000 });
  await mPage.goto(`${BASE_URL}/analytics`, { waitUntil: 'networkidle' });
  await mPage.waitForTimeout(1000);
  await mPage.screenshot({ path: path.join(OUT_DIR, '06_analytics_mobile.png'), fullPage: false });

  await browser.close();
  console.log('Captured 6 screenshots in docs/screenshots/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
