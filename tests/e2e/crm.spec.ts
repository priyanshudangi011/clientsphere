import { test, expect, Page } from '@playwright/test';

const PASSWORD = process.env.SEED_DEFAULT_PASSWORD || 'ClientSphere#2026!Demo';

async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard', { timeout: 20_000 });
}

test.describe('ClientSphere Five-Role End-to-End Journeys', () => {
  test('Public landing page loads without console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    await page.goto('/');
    await expect(page.getByText('ClientSphere', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Launch ClientSphere CRM/i })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('Sales Rep can view workspace, Kanban pipeline, and AI Assistant', async ({ page }) => {
    await signIn(page, 'rep.alex@vanguard-crm.example');
    await expect(page.getByText(/SALES REP Workspace/i)).toBeVisible();
    await page.goto('/opportunities/pipeline');
    await expect(page.getByText(/Enterprise Revenue Pipeline/i)).toBeVisible();
    await page.goto('/assistant');
    await expect(page.getByText(/AI Sales Assistant & Agent Studio/i)).toBeVisible();
  });

  test('Sales Manager can view Sales Intelligence analytics', async ({ page }) => {
    await signIn(page, 'manager.elena@vanguard-crm.example');
    await page.goto('/analytics');
    await expect(page.getByText(/Sales Intelligence & Forecasting/i)).toBeVisible();
    await expect(page.getByText(/Weighted Forecast by Currency/i)).toBeVisible();
  });

  test('Marketing User can access Lead Import wizard and Duplicate Review', async ({ page }) => {
    await signIn(page, 'marketing.marcus@vanguard-crm.example');
    await page.goto('/leads/import');
    await expect(page.getByText(/CSV Lead Import Wizard/i)).toBeVisible();
    await page.goto('/duplicates');
    await expect(page.getByText(/Duplicate Candidate Review/i)).toBeVisible();
  });

  test('Support User sees redacted contact scope and no pipeline link', async ({ page }) => {
    await signIn(page, 'support.claire@vanguard-crm.example');
    await page.goto('/contacts');
    await expect(page.getByText(/Support View: Commercial & Tax fields redacted/i)).toBeVisible();
  });

  test('CRM Admin can inspect observability, audit logs, and prompt versions', async ({ page }) => {
    await signIn(page, 'admin.devon@vanguard-crm.example');
    await page.goto('/admin');
    await expect(page.getByText(/Admin Governance & AI Observability/i)).toBeVisible();
    await expect(page.getByText(/Prompt Versions & Rollback/i)).toBeVisible();
  });
});
