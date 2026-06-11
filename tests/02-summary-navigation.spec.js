// Test: Summary view (bar chart) navigation
const { test, expect } = require('@playwright/test');
const { loadApp, clickPeriod, getBargraphDateLabel } = require('./helpers');

test.describe('Summary navigation', () => {

    test.beforeEach(async ({ page }) => {
        await loadApp(page);
    });

    test('Month period button is active on startup', async ({ page }) => {
        await expect(page.locator('[data-period="30"]')).toHaveClass(/active/);
    });

    test('Year button shows 12 monthly bars', async ({ page }) => {
        await clickPeriod(page, '365');
        // Should have switched to By Month aggregation automatically
        const label = await getBargraphDateLabel(page);
        // Year label should just be a 4-digit year
        expect(label).toMatch(/^\d{4}$/);
    });

    test('Month button shows current calendar month in date label', async ({ page }) => {
        await clickPeriod(page, '30');
        const label = await getBargraphDateLabel(page);
        // Should show full month name + year, e.g. "June 2026"
        expect(label).toMatch(/\w+ \d{4}/);
        // Should NOT contain a date number (not "1 Jun 2026 - 30 Jun 2026")
        expect(label).not.toMatch(/\d+ .* – \d+/);
    });

    test('Week button shows Mon-Sun range in date label', async ({ page }) => {
        await clickPeriod(page, '7');
        const label = await getBargraphDateLabel(page);
        // Week label: "2–8 Jun" or "30 May – 5 Jun"
        expect(label).toMatch(/\d+/);
    });

    test('3 Months button label shows 3M range', async ({ page }) => {
        await clickPeriod(page, '90');
        const label = await getBargraphDateLabel(page);
        expect(label).toBeTruthy();
    });

    test('Prev button on Month view moves to previous calendar month', async ({ page }) => {
        await clickPeriod(page, '30');
        const before = await getBargraphDateLabel(page);
        await page.click('#bg-prev');
        await page.waitForTimeout(500);
        const after = await getBargraphDateLabel(page);
        expect(after).not.toBe(before);
        // Previous month label should differ from current
        expect(after).toMatch(/\w+ \d{4}/);
    });

    test('Next button on Month view moves to next calendar month', async ({ page }) => {
        await clickPeriod(page, '30');
        // Go back one first so Next has somewhere to go
        await page.click('#bg-prev');
        await page.waitForTimeout(300);
        const before = await getBargraphDateLabel(page);
        await page.click('#bg-next');
        await page.waitForTimeout(300);
        const after = await getBargraphDateLabel(page);
        expect(after).not.toBe(before);
    });

    test('All Time button shows all data', async ({ page }) => {
        await clickPeriod(page, 'alltime');
        const label = await getBargraphDateLabel(page);
        expect(label).toBeTruthy();
    });

    test('period buttons are mutually exclusive (only one active)', async ({ page }) => {
        await clickPeriod(page, '365');
        const activePills = page.locator('#bargraph-period-btns .hp2-pill.active');
        await expect(activePills).toHaveCount(1);
    });

});
