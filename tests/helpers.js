// Shared helpers for myheatpump2 Playwright tests

const BASE_URL = process.env.EMONCMS_URL     || 'http://localhost:8081';
const APP_ID   = process.env.EMONCMS_APP_ID  || '1';
const READKEY  = process.env.EMONCMS_READKEY || '900f7cfe93502910f4d7e4498f0f13f0';
const APP_URL  = `${BASE_URL}/app/view?id=${APP_ID}&readkey=${READKEY}`;

/**
 * Navigate to the app and wait for it to finish loading.
 * The app starts in bar chart (summary) view.
 */
async function loadApp(page) {
    await page.goto(APP_URL);
    // Wait for the bargraph controls to be visible — confirms app has initialised
    await page.waitForSelector('#bargraph-controls', { state: 'visible', timeout: 15000 });
    // Wait for the chart canvas to be present
    await page.waitForSelector('#hp2-chart', { timeout: 10000 });
    // Allow initial data load + processing overlay to clear
    await page.waitForFunction(() => {
        const overlay = document.getElementById('hp2-overlay');
        return !overlay || overlay.style.display === 'none';
    }, { timeout: 20000 });
}

/**
 * Click a period button by its data-period value and wait for data to load.
 */
async function clickPeriod(page, period) {
    await page.click(`[data-period="${period}"]`);
    await page.waitForFunction(() => {
        const o = document.getElementById('hp2-overlay');
        return !o || o.style.display === 'none';
    }, { timeout: 15000 });
}

/**
 * Switch to the power graph by clicking a bar, then wait for it to load.
 */
async function drillToday(page) {
    // Click the "Today" button in the power graph controls if already in powergraph
    // OR navigate via bar chart drill-down
    await page.click('[data-pgday="0"]').catch(() => {});
    await page.waitForSelector('#powergraph-controls', { state: 'visible' });
    await page.waitForFunction(() => {
        const o = document.getElementById('hp2-overlay');
        return !o || o.style.display === 'none';
    }, { timeout: 15000 });
}

/**
 * Get the text content of the bargraph date label.
 */
async function getBargraphDateLabel(page) {
    return page.textContent('#bargraph-date-label');
}

/**
 * Get the text content of the power graph date label.
 */
async function getPGDateLabel(page) {
    return page.textContent('#pg-date-label');
}

/**
 * Check the browser console for JS errors during a test.
 * Call this at the start of a test to begin collection.
 */
function collectConsoleErrors(page) {
    const errors = [];
    page.on('console', msg => {
        if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', err => errors.push(err.message));
    return errors;
}

module.exports = { loadApp, clickPeriod, drillToday, getBargraphDateLabel, getPGDateLabel, collectConsoleErrors, APP_URL };
