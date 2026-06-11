// @ts-check
const { defineConfig, devices } = require('@playwright/test');

// Override via environment variables for different instances:
//   EMONCMS_URL=http://localhost:8081
//   EMONCMS_APP_ID=1
//   EMONCMS_READKEY=your_read_api_key
const BASE_URL = process.env.EMONCMS_URL  || 'http://localhost:8081';
const APP_ID   = process.env.EMONCMS_APP_ID  || '1';
const READKEY  = process.env.EMONCMS_READKEY || '900f7cfe93502910f4d7e4498f0f13f0';
const APP_URL  = `${BASE_URL}/app/view?id=${APP_ID}&readkey=${READKEY}`;

module.exports = defineConfig({
    testDir: './tests',
    timeout: 30000,
    expect: { timeout: 8000 },
    fullyParallel: false,
    workers: 1,  // single worker — all tests share the same local Docker server
    retries: 1,
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        baseURL: APP_URL,
        headless: true,
        screenshot: 'only-on-failure',
        video: 'retain-on-failure',
    },
    projects: [
        {
            name: 'desktop',
            use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
        },
        {
            name: 'tablet',
            use: { ...devices['iPad (gen 7)'] },
        },
        {
            name: 'mobile',
            use: { ...devices['iPhone 12'] },
        },
    ],
});

module.exports.APP_URL = APP_URL;
