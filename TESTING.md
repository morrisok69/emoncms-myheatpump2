# Testing myheatpump2

## Automated tests (Playwright)

The automated test suite covers app load, navigation, toggle interactions, drill-down flows, power graph behaviour, and basic responsive layout checks. Tests run against a local emoncms instance.

### Prerequisites

- [Node.js](https://nodejs.org/) v18 or later
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) running
- A local emoncms instance with myheatpump2 installed and configured (see project README)

### Setup

**1. Install dependencies**
```bash
npm install
npx playwright install chromium
```

**2. Make the app publicly accessible** (required for tests to access the app without login)

In your local emoncms, run:
```sql
UPDATE app SET public=1 WHERE id=<your_app_id>;
```

Or via Docker:
```bash
docker exec <container_name> mysql -uemoncms -pemoncms emoncms -e "UPDATE app SET public=1 WHERE id=1;"
docker exec <container_name> redis-cli FLUSHALL
```

**3. Configure connection** (optional — defaults work for the standard Docker setup)

The tests use these environment variables:

| Variable | Default | Description |
|---|---|---|
| `EMONCMS_URL` | `http://localhost:8081` | Base URL of your emoncms instance |
| `EMONCMS_APP_ID` | `1` | Numeric app ID of your myheatpump2 instance |
| `EMONCMS_READKEY` | *(project default)* | Read API key from emoncms My Account page |

Set them in a `.env` file or inline when running tests:
```bash
EMONCMS_URL=http://localhost:8081 EMONCMS_READKEY=your_key npm test
```

### Running tests

```bash
# All tests, desktop viewport (recommended first run)
npm run test:desktop

# All viewports (desktop + tablet + mobile)
npm test

# Watch a test run in a browser window
npm run test:headed

# View HTML report from last run
npm run test:report
```

### What the tests cover

| File | What it tests |
|---|---|
| `01-load.spec.js` | App loads, no JS errors, live panel, stats strip |
| `02-summary-navigation.spec.js` | Period buttons, Prev/Next, date labels |
| `03-summary-toggles.spec.js` | Mode filter buttons, legend toggles, Labels button |
| `04-drilldown.spec.js` | Bar → power graph drill-down and back |
| `05-powergraph.spec.js` | Navigation, series toggles, detail section, drag-to-zoom |
| `06-responsive.spec.js` | Layout at desktop/tablet/mobile viewports, screenshots |

### Interpreting results

- **Screenshots and videos** are saved to `test-results/` on failure — open them to see exactly what the browser showed
- **HTML report** (`npm run test:report`) gives a full test-by-test breakdown with timings
- The `heatpumpmonitor.org` community rank feature will show a CORS error in tests — this is expected on localhost and filtered out. It works correctly on a production emoncms.org instance.

---

## Manual tests

These require a real browser and cannot be fully automated:

### Must test manually

- **Chart rendering** — visually confirm bars, lines, colours, label positioning, DHW shading, axis scales
- **Dark mode** — toggle emoncms theme and check all colours, contrast, and readability
- **Pinch-to-zoom** — on a real phone/tablet, confirm two-finger pinch zooms the power graph correctly
- **Live data** — on a live emoncms.org instance, confirm the Live panel updates every 10 seconds
- **Today button** — on a live instance, confirm Today shows the actual current day's data
- **Feed configuration edge cases** — test with only basic feeds (electric + heat only), confirm app loads gracefully without optional feeds like flow rate, DHW temp, room temp

### Good to test manually

- **Advanced options** — enable Carnot simulator, Instantaneous COP, Defrosts on real heat pump data
- **Community rank** — requires a full year's data on heatpumpmonitor.org
- **Multi-year drill-down** — All Time → Year → Month chain (needs 18+ months of data)
- **Performance** — drag-to-zoom and Prev/Next feel smooth on a slower device

See `TEST_PLAN.md` for the full test checklist.
