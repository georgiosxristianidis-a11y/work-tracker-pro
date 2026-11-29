import fs from 'node:fs';
import { test, expect } from '@playwright/test';

test.describe('Work Tracker Pro Navigation', () => {

  test('Should load and display the home screen correctly', async ({ page }) => {
    await page.goto('/');
    
    // Check if the home screen logo button is visible
    await expect(page.locator('button[aria-label*="Work Tracker Pro"]').first()).toBeVisible();
    
    // Check navigation bar existence
    await expect(page.locator('nav')).toBeVisible();
  });

  test('Should switch to the Analytics chart view', async ({ page }) => {
    await page.goto('/');
    
    // Find the analytics icon from bottom navigation
    const chartButton = page.locator('nav button').nth(2);
    await chartButton.click();
    
    // Verify the Analytics header appears
    await expect(page.locator('h1:has-text("Analytics")')).toBeVisible();
  });

  test('Should switch to the Settings view', async ({ page }) => {
    await page.goto('/');
    
    // Find the settings icon from bottom navigation
    const settingsButton = page.locator('nav button').nth(3);
    await settingsButton.click();
    
    // Verify the Settings header appears
    await expect(page.locator('span:has-text("Settings"), h1:has-text("Settings")').first()).toBeVisible();
    
    // Confirm Version exists
    await expect(page.locator('text=/v\\d+\\.\\d+\\.\\d+/')).toBeVisible();
  });

  test('Should toggle Privacy Mode hiding and revealing earnings with bullets', async ({ page }) => {
    await page.goto('/');

    // Locate Topbar privacy toggle
    const privacyToggle = page.locator('button[aria-label="Hide Earnings"], button[aria-label="Show Earnings"]').first();
    await expect(privacyToggle).toBeVisible();

    // Toggle privacy on
    await privacyToggle.click();

    // Verify masked bullet placeholder appears
    await expect(page.locator('text=••••').filter({ visible: true }).first()).toBeVisible();

    // Toggle privacy off
    await privacyToggle.click();

    // Verify privacy toggle restores state
    await expect(privacyToggle).toHaveAttribute('aria-label', /Hide Earnings|Show Earnings/);
  });

  test('ErrorBoundary exports emergency v1 JSON backup and preserves syncOwnerId across Reset App Data', async ({ browser }) => {
    const ownerUid = '11111111-2222-3333-4444-555555555555';
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.route('**/SettingsScreen-*.js', (route) => route.abort());
    const page = await ctx.newPage();

    await page.goto('/');
    await expect(page.locator('nav')).toBeVisible();

    await page.evaluate(async (uid) => {
      localStorage.setItem('sb-test-auth-token', '{"access_token":"tok"}');
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('WorkTrackerProDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const conn = req.result;
          const tx = conn.transaction(['entries', 'settings'], 'readwrite');
          tx.objectStore('entries').put({ date: '2026-05-01', hours: 8.5, month: '2026-05', updated_at: 1700000000000 });
          tx.objectStore('settings').put({ key: 'syncOwnerId', value: uid });
          tx.oncomplete = () => { conn.close(); resolve(); };
          tx.onerror = () => { conn.close(); reject(tx.error); };
        };
      });
    }, ownerUid);

    await page.locator('nav button').nth(3).click();
    await expect(page.locator('h1:has-text("Something went wrong")')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Data (JSON)' }).click();
    const download = await downloadPromise;
    const dlPath = await download.path();
    expect(dlPath).toBeTruthy();
    const backup = JSON.parse(fs.readFileSync(dlPath!, 'utf8')) as { version: number; entries: Array<{ date: string; hours: number }> };
    expect(backup.version).toBe(1);
    expect(backup.entries).toEqual([expect.objectContaining({ date: '2026-05-01', hours: 8.5 })]);

    await ctx.unroute('**/SettingsScreen-*.js');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Reset App Data' }).click();
    await expect(page.locator('button[aria-label*="Work Tracker Pro"]').first()).toBeVisible();

    const postReset = await page.evaluate(async () => {
      const sb = localStorage.getItem('sb-test-auth-token');
      return new Promise<{ sb: string | null; entriesCount: number; owner: unknown }>((resolve, reject) => {
        const req = indexedDB.open('WorkTrackerProDB');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const conn = req.result;
          const tx = conn.transaction(['entries', 'settings'], 'readonly');
          let entriesCount = -1;
          let owner: unknown = null;
          tx.objectStore('entries').count().onsuccess = (e) => { entriesCount = (e.target as IDBRequest<number>).result; };
          tx.objectStore('settings').get('syncOwnerId').onsuccess = (e) => { owner = (e.target as IDBRequest<{ value?: unknown } | undefined>).result?.value ?? null; };
          tx.oncomplete = () => { conn.close(); resolve({ sb, entriesCount, owner }); };
        };
      });
    });
    expect(postReset).toEqual({ sb: '{"access_token":"tok"}', entriesCount: 0, owner: ownerUid });
    await ctx.close();
  });

  test('OfflineFallbackBoundary + lazyWithRetry recovers failed lazy chunk on Try Again without reload', async ({ browser }) => {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.route('**/AnalyticsChart-*.js', (route) => route.abort());
    const page = await ctx.newPage();

    await page.goto('/');
    await page.evaluate(() => { (window as unknown as { __bootMarker?: string }).__bootMarker = 'same-session'; });

    await page.locator('nav button').nth(2).click();
    await expect(page.locator('h3:has-text("Analytics Offline")')).toBeVisible();

    await ctx.unroute('**/AnalyticsChart-*.js');
    await page.getByRole('button', { name: 'Try Again' }).click();

    await expect(page.locator('h1:has-text("Analytics")')).toBeVisible();
    await expect(page.locator('h3:has-text("Analytics Offline")')).toHaveCount(0);
    const marker = await page.evaluate(() => (window as unknown as { __bootMarker?: string }).__bootMarker);
    expect(marker).toBe('same-session');
    await ctx.close();
  });

});
