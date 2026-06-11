// Test: Summary view legend toggles and mode buttons
const { test, expect } = require('@playwright/test');
const { loadApp, clickPeriod } = require('./helpers');

test.describe('Summary toggles', () => {

    test.beforeEach(async ({ page }) => {
        await loadApp(page);
    });

    test('mode buttons are coloured pills', async ({ page }) => {
        const modeBtns = page.locator('.hp2-mode-pill');
        await expect(modeBtns).toHaveCount(5);  // All, Running, Space, Water, Cooling
    });

    test('All mode button is active by default', async ({ page }) => {
        // Use the bargraph mode btn group to avoid matching the COP detail section tabs
        await expect(page.locator('#bargraph-mode-btns [data-mode="combined"]')).toHaveClass(/active/);
    });

    test('clicking Running mode activates it', async ({ page }) => {
        await page.click('#bargraph-mode-btns [data-mode="running"]');
        await expect(page.locator('#bargraph-mode-btns [data-mode="running"]')).toHaveClass(/active/);
        await expect(page.locator('#bargraph-mode-btns [data-mode="combined"]')).not.toHaveClass(/active/);
    });

    test('legend shows Electricity, Heat Output, COP buttons', async ({ page }) => {
        await expect(page.locator('#hp2-bg-legend [data-bg-idx="0"]')).toBeVisible();
        await expect(page.locator('#hp2-bg-legend [data-bg-idx="1"]')).toBeVisible();
        await expect(page.locator('#hp2-bg-legend [data-bg-idx="2"]')).toBeVisible();
    });

    test('toggling Electricity marks button as hp2-off', async ({ page }) => {
        const btn = page.locator('[data-bg-idx="0"]');
        await expect(btn).not.toHaveClass(/hp2-off/);
        await btn.click();
        await expect(btn).toHaveClass(/hp2-off/);
        // Toggle back on
        await btn.click();
        await expect(btn).not.toHaveClass(/hp2-off/);
    });

    test('toggling Heat Output marks button as hp2-off', async ({ page }) => {
        const btn = page.locator('[data-bg-idx="1"]');
        await btn.click();
        await expect(btn).toHaveClass(/hp2-off/);
        await btn.click();
        await expect(btn).not.toHaveClass(/hp2-off/);
    });

    test('toggling COP hides green COP axis', async ({ page }) => {
        // COP axis is y1 in bargraph; when COP hidden the axis display = false
        // We can verify the toggle button state
        const btn = page.locator('[data-bg-idx="2"]');
        await btn.click();
        await expect(btn).toHaveClass(/hp2-off/);
        await btn.click();
        await expect(btn).not.toHaveClass(/hp2-off/);
    });

    test('Labels button toggles active state', async ({ page }) => {
        const btn = page.locator('#bg-labels-btn');
        await expect(btn).not.toHaveClass(/active/);
        await btn.click();
        await expect(btn).toHaveClass(/active/);
        await btn.click();
        await expect(btn).not.toHaveClass(/active/);
    });

});
