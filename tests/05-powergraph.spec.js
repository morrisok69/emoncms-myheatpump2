// Test: Power graph navigation, toggles, zoom
const { test, expect } = require('@playwright/test');
const { loadApp, getPGDateLabel, collectConsoleErrors } = require('./helpers');

async function openPowerGraph(page) {
    await page.click('#bg-live-btn');
    await page.waitForSelector('#powergraph-controls', { state: 'visible', timeout: 10000 });
    await page.waitForFunction(() => {
        const o = document.getElementById('hp2-overlay');
        return !o || o.style.display === 'none';
    }, { timeout: 15000 });
}

test.describe('Power graph', () => {

    test.beforeEach(async ({ page }) => {
        await loadApp(page);
        await openPowerGraph(page);
    });

    test('Today button shows full day label (no time)', async ({ page }) => {
        await page.click('[data-pgday="0"]');
        await page.waitForFunction(() => {
            const o = document.getElementById('hp2-overlay');
            return !o || o.style.display === 'none';
        }, { timeout: 15000 });
        const label = await getPGDateLabel(page);
        // Full day label: "7 Jun 2026" — no time component
        expect(label.trim()).toMatch(/^\d+ \w+ \d{4}$/);
    });

    test('6h button updates date label to include time range', async ({ page }) => {
        await page.click('[data-pgtime="6"]');
        await page.waitForFunction(() => {
            const o = document.getElementById('hp2-overlay');
            return !o || o.style.display === 'none';
        }, { timeout: 15000 });
        const label = await getPGDateLabel(page);
        // Partial-day label should include times: "7 Jun 2026  14:00 – 20:00"
        expect(label).toMatch(/\d{2}:\d{2}/);
    });

    test('Prev button changes date label', async ({ page }) => {
        const before = await getPGDateLabel(page);
        await page.click('#pg-left');
        await page.waitForFunction(() => {
            const o = document.getElementById('hp2-overlay');
            return !o || o.style.display === 'none';
        }, { timeout: 15000 });
        const after = await getPGDateLabel(page);
        expect(after).not.toBe(before);
    });

    test('series toggle buttons are visible', async ({ page }) => {
        const toggles = page.locator('#hp2-series-toggles .hp2-toggle-btn');
        const count = await toggles.count();
        expect(count).toBeGreaterThan(3);  // at least Electric, Heat, Flow, Return
    });

    test('toggling a series marks it hp2-off', async ({ page }) => {
        // Find the first non-mode series toggle
        const btn = page.locator('#hp2-series-toggles .hp2-toggle-btn').first();
        await expect(btn).not.toHaveClass(/hp2-off/);
        await btn.click();
        await expect(btn).toHaveClass(/hp2-off/);
        // Toggle back
        await btn.click();
        await expect(btn).not.toHaveClass(/hp2-off/);
    });

    test('Show detail section expands', async ({ page }) => {
        const toggle = page.locator('#hp2-stats-toggle');
        await expect(toggle).toBeVisible();
        const body = page.locator('#hp2-stats-body');
        await expect(body).not.toBeVisible();
        await toggle.click();
        await expect(body).toBeVisible();
    });

    test('COP modes in detail section are clickable', async ({ page }) => {
        await page.locator('#hp2-stats-toggle').click();
        // Use the cop-mode container to avoid matching bargraph mode buttons
        const waterMode = page.locator('.hp2-cop-mode[data-mode="water_heating"]');
        await waterMode.click();
        await expect(waterMode).toHaveClass(/active/);
        await expect(page.locator('.hp2-cop-mode[data-mode="combined"]')).not.toHaveClass(/active/);
    });

    test('Reset zoom button is hidden by default', async ({ page }) => {
        await expect(page.locator('#pg-reset-zoom')).not.toBeVisible();
    });

    test('drag-to-zoom shows Reset button', async ({ page }) => {
        const canvas = page.locator('#hp2-chart');
        const box = await canvas.boundingBox();
        // Drag across roughly 30% of the chart width
        const startX = box.x + box.width * 0.2;
        const endX   = box.x + box.width * 0.5;
        const midY   = box.y + box.height * 0.5;
        await page.mouse.move(startX, midY);
        await page.mouse.down();
        await page.mouse.move(endX, midY, { steps: 10 });
        await page.mouse.up();
        // Reset button should now be visible
        await expect(page.locator('#pg-reset-zoom')).toBeVisible({ timeout: 3000 });
    });

    test('Reset button hides after click', async ({ page }) => {
        // Zoom first
        const canvas = page.locator('#hp2-chart');
        const box = await canvas.boundingBox();
        await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 10 });
        await page.mouse.up();
        await expect(page.locator('#pg-reset-zoom')).toBeVisible({ timeout: 3000 });
        // Click Reset
        await page.click('#pg-reset-zoom');
        await expect(page.locator('#pg-reset-zoom')).not.toBeVisible({ timeout: 3000 });
    });

    test('no JS errors during power graph interactions', async ({ page }) => {
        const errors = collectConsoleErrors(page);
        await page.click('[data-pgday="0"]');
        await page.waitForFunction(() => {
            const o = document.getElementById('hp2-overlay');
            return !o || o.style.display === 'none';
        }, { timeout: 15000 });
        await page.click('#pg-left');
        await page.waitForTimeout(1000);
        expect(errors).toEqual([]);
    });

});
