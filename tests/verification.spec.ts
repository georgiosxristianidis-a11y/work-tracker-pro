import { test, expect } from '@playwright/test';
import { decodePairingPayload, encodePairingPayload, mergeEntries, PairingPayload } from '../src/lib/device-pairing';
import { Entry } from '../src/lib/db';

test.describe('Live Verification: New Features & Tasks', () => {

  test('1. Topbar and Hero space air: titles removed, logo & clock intact', async ({ page }) => {
    await page.goto('/');

    // 1.1 Verify "Work Tracker Pro" visible text is absent from Topbar
    const topbarText = page.locator('div.absolute').first().locator('span:has-text("Work Tracker Pro")');
    await expect(topbarText).toHaveCount(0);

    // 1.2 Verify Logo button exists with correct aria-label and clock is present
    const logoButton = page.locator('button[aria-label="Work Tracker Pro"]');
    await expect(logoButton).toBeVisible();

    // 1.3 Verify Clock is ticking inside Topbar
    const clock = logoButton.locator('..').locator('span.text-micro');
    await expect(clock).toBeVisible();
    await expect(clock).toHaveText(/\d{2}:\d{2}/);

    // 1.4 Verify "PRO ENGINE" micro-header is absent from hero card
    const heroMicroHeader = page.locator('text=PRO ENGINE');
    await expect(heroMicroHeader).toHaveCount(0);
  });

  test('2. Bank-grade Privacy mode masks numbers with ••••', async ({ page }) => {
    await page.goto('/');

    const privacyButton = page.locator('button[aria-label="Hide Earnings"], button[aria-label="Show Earnings"]').first();
    await expect(privacyButton).toBeVisible();

    // Turn privacy on
    await privacyButton.click();

    // Verify •••• appears in balance/card
    const bulletText = page.locator('text=••••').filter({ visible: true });
    await expect(bulletText.first()).toBeVisible();

    // Turn privacy off
    await privacyButton.click();
    await page.waitForTimeout(300);
  });

  test('3. Device Pairing: QR Code generates 100% offline (no missing cloud error)', async ({ page }) => {
    await page.goto('/');

    // Navigate to Settings
    const settingsTab = page.locator('nav button').nth(3);
    await settingsTab.click();

    // Verify Settings Screen loaded
    await expect(page.locator('[data-testid="settings-title"], span:has-text("Settings"), span:has-text("Настройки"), span:has-text("Ρυθμίσεις")').first()).toBeVisible();

    // Find and click the Device Pairing button
    const pairButton = page.locator('button:has-text("Pair Device"), button:has-text("Привязать устройство")').first();
    await pairButton.scrollIntoViewIfNeeded();
    await expect(pairButton).toBeVisible();
    await pairButton.click();

    // Verify modal is open and has translated title
    await expect(page.locator('h3:has-text("Синхронизация устройств"), h3:has-text("Device Pairing"), h3:has-text("Σύζευξη συσκευών")').first()).toBeVisible();

    // CRITICAL: Verify that the error message is NOT displayed!
    const cloudError = page.locator('text="Для сопряжения необходима настройка облачного подключения", text="Cloud connection required for pairing."');
    await expect(cloudError).toHaveCount(0);

    // Verify QR Code container is rendered (SECURE SYNC badge + QR Code SVG)
    await expect(page.locator('text=SECURE SYNC')).toBeVisible({ timeout: 5000 });
    const qrSvg = page.locator('[data-testid="branded-qr-canvas"] svg');
    await expect(qrSvg).toBeVisible({ timeout: 5000 });

    // Ensure the QR code actually generated matrix elements and is not an empty blank square
    const qrElementsCount = await qrSvg.locator('rect, path, circle').count();
    expect(qrElementsCount).toBeGreaterThan(10);

    // Verify brand logo overlay badge "27" is rendered in center (exact match avoids colliding with Topbar XX:27 clock)
    const brandBadge = page.locator('[data-testid="branded-qr-canvas"] + div span').filter({ hasText: /^27$/ });
    await expect(brandBadge).toBeVisible();

    // Verify copy button is present and clickable
    const copyButton = page.locator('button:has-text("Копировать"), button:has-text("Copy"), button:has-text("Αντιγραφή")').first();
    await expect(copyButton).toBeVisible();
  });

  test('4. Logic check: P2P payload encoding, decoding and Smart Merge', async () => {
    const sampleEntries: Entry[] = [
      { date: '2026-10-01', hours: 8, month: '2026-10', updated_at: 1000 },
      { date: '2026-10-02', hours: 6, month: '2026-10', updated_at: 2000 }
    ];

    const payload: PairingPayload = {
      v: 1,
      t: Date.now(),
      uid: 'device-test-123',
      dev: 'device-test-123',
      entries: sampleEntries.map(e => ({ date: e.date, hours: e.hours, updated_at: e.updated_at }))
    };

    // Encode
    const encoded = encodePairingPayload(payload);
    expect(encoded).toBeTruthy();
    expect(typeof encoded).toBe('string');

    // Decode
    const decoded = decodePairingPayload(`https://example.com/?pair=${encoded}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.uid).toBe('device-test-123');
    expect(decoded?.entries?.length).toBe(2);
    expect(decoded?.entries?.[0].hours).toBe(8);

    // Merge logic
    const existingLocal: Entry[] = [
      { date: '2026-10-01', hours: 4, month: '2026-10', updated_at: 500 },
      { date: '2026-10-03', hours: 7, month: '2026-10', updated_at: 3000 }
    ];

    const remoteEntries: Entry[] = decoded!.entries!.map(e => ({
      date: e.date,
      hours: e.hours,
      month: e.date.substring(0, 7),
      updated_at: e.updated_at
    }));

    const result = mergeEntries(existingLocal, remoteEntries);
    expect(result.merged.length).toBe(3);
    const oct1 = result.merged.find(e => e.date === '2026-10-01');
    expect(oct1?.hours).toBe(8);
  });

  test('5. Safe Union Guarantee: remote 0 hours / empty base NEVER wipes local entries', async () => {
    const sacredLocalEntries: Entry[] = [
      { date: '2026-10-01', hours: 8, month: '2026-10', updated_at: 1000 },
      { date: '2026-10-02', hours: 7.5, month: '2026-10', updated_at: 1000 }
    ];

    // Remote tries to delete 2026-10-01 by sending 0 hours with newer timestamp
    const adversarialRemoteEntries: Entry[] = [
      { date: '2026-10-01', hours: 0, month: '2026-10', updated_at: 9999 }
    ];

    const result = mergeEntries(sacredLocalEntries, adversarialRemoteEntries);

    // Assert that local 8 hours and 7.5 hours are NEVER wiped out
    expect(result.merged.length).toBe(2);
    const oct1 = result.merged.find(e => e.date === '2026-10-01');
    expect(oct1?.hours).toBe(8);
    const oct2 = result.merged.find(e => e.date === '2026-10-02');
    expect(oct2?.hours).toBe(7.5);
  });

  test('6. Strict Language Isolation & Device Pairing E2E (ENG vs RUS) (#devil)', async ({ page }) => {
    await page.goto('/');

    // 6.1 Navigate to Settings
    const settingsTab = page.locator('nav button').nth(3);
    await settingsTab.click();

    // 6.2 Switch to ENG
    const engButton = page.locator('button:has-text("ENG")');
    await expect(engButton).toBeVisible();
    await engButton.click();

    // 6.3 Open Device Pairing modal
    const pairButtonEng = page.locator('button:has-text("Pair Device")').first();
    await pairButtonEng.scrollIntoViewIfNeeded();
    await pairButtonEng.click();

    // 6.4 Assert modal is open
    const modal = page.locator('div.fixed.z-\\[130\\]');
    await expect(modal).toBeVisible();

    // Wait for generation to complete and QR to be visible
    await expect(modal.locator('text=SECURE SYNC')).toBeVisible({ timeout: 5000 });

    // Assert NO Cyrillic in English mode
    const engModalText = await modal.innerText();
    const cyrillicRegex = /[\u0400-\u04FF]/;
    expect(cyrillicRegex.test(engModalText), `Unexpected Cyrillic in English mode: ${engModalText}`).toBe(false);

    // Assert 8-character fallback code exists and matches XXXX-XXXX
    const codeBox = modal.locator('span.font-mono').first();
    await expect(codeBox).toBeVisible();
    const codeText = (await codeBox.innerText()).trim();
    expect(codeText).toMatch(/[A-Z0-9]{4}-[A-Z0-9]{4}/);

    // 6.5 Switch to "Have a code?" tab
    const haveCodeTab = modal.locator('button:has-text("Have a code?")');
    await expect(haveCodeTab).toBeVisible();
    await haveCodeTab.click();

    // Assert tab content is English without Cyrillic
    const haveCodeText = await modal.innerText();
    expect(cyrillicRegex.test(haveCodeText), `Unexpected Cyrillic in Have a code tab: ${haveCodeText}`).toBe(false);
    await expect(modal.locator('button:has-text("Open Scanner")')).toBeVisible();

    // Test input formatting
    const codeInput = modal.locator('input[placeholder="6Q9E-VUBT"]');
    await expect(codeInput).toBeVisible();
    await codeInput.fill('abcd1234');
    await expect(codeInput).toHaveValue('ABCD-1234');

    // 6.6 Close modal
    const closeButton = modal.locator('button:has(svg)').first();
    await closeButton.click();
    await expect(modal).toHaveCount(0);

    // 6.7 Switch to RUS
    const rusButton = page.locator('button:has-text("RUS")');
    await rusButton.click();

    // Open Pair Device in Russian
    const pairButtonRus = page.locator('button:has-text("Привязать устройство")').first();
    await pairButtonRus.scrollIntoViewIfNeeded();
    await pairButtonRus.click();

    // Assert Russian modal is open and has Cyrillic text
    await expect(modal).toBeVisible();
    const rusModalText = await modal.innerText();
    expect(cyrillicRegex.test(rusModalText), 'Expected Russian text in RUS mode').toBe(true);
    await expect(modal.locator('text=Синхронизация устройств')).toBeVisible();
    await expect(modal.locator('text=У меня есть код')).toBeVisible();

    // Clean up
    await closeButton.click();
  });

});
