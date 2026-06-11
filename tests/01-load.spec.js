// Test: App loads correctly with no errors
const { test, expect } = require('@playwright/test');
const { loadApp, collectConsoleErrors } = require('./helpers');

test.describe('App load', () => {

    test('loads without JavaScript errors', async ({ page }) => {
        const errors = collectConsoleErrors(page);
        await loadApp(page);
        // Filter out expected errors from external service calls that are blocked by
        // CORS on localhost (heatpumpmonitor.org only allows production origins).
        // The CORS block produces two errors: the CORS message and the follow-up
        // "Failed to load resource" network error.
        const unexpected = errors.filter(e =>
            !e.includes('heatpumpmonitor.org') &&
            !e.includes('Failed to load resource')
        );
        expect(unexpected, 'Unexpected JS errors on load').toEqual([]);
    });

    test('shows summary (bar chart) view on startup', async ({ page }) => {
        await loadApp(page);
        await expect(page.locator('#bargraph-controls')).toBeVisible();
        await expect(page.locator('#powergraph-controls')).not.toBeVisible();
    });

    test('live panel shows 4 metric cards', async ({ page }) => {
        await loadApp(page);
        await expect(page.locator('.hp2-live-header')).toBeVisible();
        await expect(page.locator('.hp2-live-header')).toContainText('Live');
        const cards = page.locator('.hp2-metric-card');
        await expect(cards).toHaveCount(4);
    });

    test('all-time stats strip shows electricity, heat, SCOP', async ({ page }) => {
        await loadApp(page);
        await expect(page.locator('#total_elec')).not.toHaveText('—');
        await expect(page.locator('#total_heat')).not.toHaveText('—');
        await expect(page.locator('#total_cop')).not.toHaveText('—');
    });

    test('chart canvas is present and has non-zero dimensions', async ({ page }) => {
        await loadApp(page);
        const canvas = page.locator('#hp2-chart');
        const box = await canvas.boundingBox();
        expect(box.width).toBeGreaterThan(300);
        expect(box.height).toBeGreaterThan(200);
    });

    test('pulsing live dot is visible in live panel header', async ({ page }) => {
        await loadApp(page);
        // Scope to the live panel header to avoid matching the Live button pulse dot
        await expect(page.locator('.hp2-live-header .hp2-live-pulse')).toBeVisible();
    });

});
