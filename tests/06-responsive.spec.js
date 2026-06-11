// Test: Responsive layout at different viewport sizes
// These tests run across the desktop, tablet, and mobile projects defined in playwright.config.js
const { test, expect } = require('@playwright/test');
const { loadApp } = require('./helpers');

test.describe('Responsive layout', () => {

    test('app loads at current viewport without horizontal scrollbar', async ({ page }) => {
        await loadApp(page);
        // Check document width doesn't exceed viewport width (no horizontal overflow)
        const overflow = await page.evaluate(() => {
            return document.documentElement.scrollWidth > document.documentElement.clientWidth;
        });
        expect(overflow).toBe(false);
    });

    test('chart canvas has positive dimensions', async ({ page }) => {
        await loadApp(page);
        const box = await page.locator('#hp2-chart').boundingBox();
        expect(box.width).toBeGreaterThan(100);
        expect(box.height).toBeGreaterThan(150);
    });

    test('live panel is visible', async ({ page }) => {
        await loadApp(page);
        await expect(page.locator('.hp2-live-header')).toBeVisible();
    });

    test('period buttons are visible and tappable', async ({ page }) => {
        await loadApp(page);
        const monthBtn = page.locator('[data-period="30"]');
        await expect(monthBtn).toBeVisible();
        // Check it has a reasonable tap target size
        const box = await monthBtn.boundingBox();
        expect(box.height).toBeGreaterThanOrEqual(24);
    });

    test('stats strip is visible', async ({ page }) => {
        await loadApp(page);
        await expect(page.locator('.hp2-stats-strip')).toBeVisible();
    });

    test('takes a full-page screenshot', async ({ page }, testInfo) => {
        await loadApp(page);
        // Screenshot saved as an attachment — useful for visual review
        const screenshot = await page.screenshot({ fullPage: false });
        await testInfo.attach('screenshot', { body: screenshot, contentType: 'image/png' });
    });

});
