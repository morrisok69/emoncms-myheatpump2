// Test: Drill-down from summary to power graph and back
const { test, expect } = require('@playwright/test');
const { loadApp, clickPeriod, getPGDateLabel, collectConsoleErrors } = require('./helpers');

test.describe('Drill-down navigation', () => {

    test.beforeEach(async ({ page }) => {
        await loadApp(page);
    });

    test('clicking a bar chart bar opens the power graph', async ({ page }) => {
        // Make sure we have some bars visible in Month view
        await clickPeriod(page, '30');
        // Click the first bar in the chart
        const canvas = page.locator('#hp2-chart');
        const box = await canvas.boundingBox();
        // Click roughly where a bar would be (25% in from left, 70% down)
        await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.7);
        // Power graph should appear
        await page.waitForSelector('#powergraph-controls', { state: 'visible', timeout: 10000 });
        await expect(page.locator('#powergraph-controls')).toBeVisible();
        await expect(page.locator('#bargraph-controls')).not.toBeVisible();
    });

    test('Summary button returns to bar chart', async ({ page }) => {
        // Go to power graph via Today button
        await clickPeriod(page, '30');
        const canvas = page.locator('#hp2-chart');
        const box = await canvas.boundingBox();
        await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.7);
        await page.waitForSelector('#powergraph-controls', { state: 'visible', timeout: 10000 });
        // Click Summary to go back
        await page.click('#pg-back');
        await page.waitForSelector('#bargraph-controls', { state: 'visible', timeout: 5000 });
        await expect(page.locator('#bargraph-controls')).toBeVisible();
        await expect(page.locator('#powergraph-controls')).not.toBeVisible();
    });

    test('Live button opens power graph', async ({ page }) => {
        await page.click('#bg-live-btn');
        await page.waitForSelector('#powergraph-controls', { state: 'visible', timeout: 10000 });
        await expect(page.locator('#powergraph-controls')).toBeVisible();
    });

    test('power graph shows date label', async ({ page }) => {
        await page.click('#bg-live-btn');
        await page.waitForSelector('#powergraph-controls', { state: 'visible', timeout: 10000 });
        await page.waitForFunction(() => {
            const o = document.getElementById('hp2-overlay');
            return !o || o.style.display === 'none';
        }, { timeout: 15000 });
        // Date label is populated by powergraph_draw after data loads — wait for it
        await page.waitForFunction(() => {
            const el = document.getElementById('pg-date-label');
            return el && el.textContent.trim().length > 0;
        }, { timeout: 10000 });
        const label = await getPGDateLabel(page);
        expect(label.trim()).toBeTruthy();
    });

    test('no JS errors during drill-down flow', async ({ page }) => {
        const errors = collectConsoleErrors(page);
        await clickPeriod(page, '30');
        const canvas = page.locator('#hp2-chart');
        const box = await canvas.boundingBox();
        await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.7);
        await page.waitForSelector('#powergraph-controls', { state: 'visible', timeout: 10000 });
        await page.click('#pg-back');
        await page.waitForSelector('#bargraph-controls', { state: 'visible', timeout: 5000 });
        expect(errors).toEqual([]);
    });

});
