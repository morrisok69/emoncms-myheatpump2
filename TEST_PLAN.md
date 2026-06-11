# myheatpump2 — Test Plan

## What can be tested automatically vs. manually

### Automated (done ✓)
- PHP syntax validation — all 4 backend files pass `php -l`
- Database health — 164 daily stats rows present, data range correct
- API endpoints — `gettotals`, `getdailydatarange` both returning correct data
- Feed metadata — all 9 feeds have correct interval (60s) and valid date ranges

### Needs manual testing (Kevin)
Everything visual, interactive, and responsive.

---

## 1. App Load & Initial State

| Test | Expected | Notes |
|---|---|---|
| App loads | Summary bar chart shows current month with daily bars | Month period active, By Day agg |
| Live panel visible | 4 metric cards in dark-bordered box with pulsing green "LIVE" header | COP, Electric, Heat, Flow Temp |
| All-time stats strip | Shows Electricity kWh, Heat Output kWh, SCOP with correct values | ~1987, ~6450, ~3.25 |
| No JavaScript errors | Browser console is clean | F12 → Console |
| Layout width | App fills full content width (no narrow 1150px column) | On full-screen desktop |

---

## 2. Summary View — Bar Chart

### Period navigation
| Test | Expected |
|---|---|
| Click **Year** | Shows 12 monthly bars (Jan–Dec), auto-switches to By Month agg |
| Click **3 Months** | Shows weekly bars for last 3 calendar months |
| Click **Month** | Shows current calendar month daily bars (e.g. 1–30 Jun) |
| Click **Week** | Shows current Mon–Sun daily bars |
| Click **All Time** | Shows all data as yearly or monthly bars depending on data span |
| **← Prev** on Month view | Goes to exactly 1st of previous month (not 2nd) |
| **Next →** on Month view | Goes to exactly 1st of next month |
| **← Prev** on Week view | Goes to previous Mon–Sun week |
| Date label | Shows "June 2026" for month, "2026" for year, "6–12 Apr" for week, etc. |

### Aggregation and drill-down
| Test | Expected |
|---|---|
| Click Year → click a month bar | Switches to that calendar month with daily bars |
| Click 3M → click a week bar | Switches to that week with daily bars |
| Click Month/Week → click a day bar | Switches to Power Graph for that day |
| Weekly bar labels | Show range "6–12 Apr" not just "6 Apr" |
| Month bar labels | Show "Apr 2026" not just a date |

### Mode filter buttons (coloured pills)
| Test | Expected |
|---|---|
| Click **▶** (Running) | Stats update; bar heights change; button turns green |
| Click **⌂** (Space) | Button turns orange; bars show space heating only |
| Click **🚰** (Water) | Button turns blue; bars show DHW only |
| Click **All** | Returns to combined view |

### Legend toggle buttons
| Test | Expected |
|---|---|
| Click **Electricity** | Blue bars disappear; kWh axis border turns yellow/amber (Heat colour, solo) or hides if Heat also off |
| Click **Heat Output** | Orange bars disappear |
| Click **COP** | Green COP line and its right axis disappear |
| Click **Outside Temp** | Only visible if feed 10 configured; removes line and indigo °C axis |
| Re-click any toggled-off button | Series reappears |
| All buttons show correct colour/off style | Active = coloured border; off = grey dashed border, hollow dot |

### Labels
| Test | Expected |
|---|---|
| Click **Labels** | kWh values appear on bars; COP values appear on COP line |
| Labels direction (COP) | Labels go above/below line based on direction — no line overlap |
| Labels inside tall bars | Tall bars show label inside (white text); short bars show above |
| Labels on Week view | Larger font (12px vs 9px) since fewer bars |
| Labels off | Click again, all labels disappear |

---

## 3. Power Graph

### Navigation
| Test | Expected |
|---|---|
| Click **Today** | Shows today midnight–midnight (e.g. "7 Jun 2026") — no time in label |
| Click **6h** | Shows last 6 hours of current view.end |
| Click **1h** | Shows last 1 hour of current view.end |
| **← Prev** in 1h view | Steps back exactly 1 hour (not 30 mins) |
| **Next →** in 1h view | Steps forward exactly 1 hour |
| **← Prev** in Today view | Goes to yesterday (midnight–midnight) |
| **Next →** in Today view | Goes to tomorrow (midnight–midnight) |
| **−** button | Doubles the window (zooms out) |
| **← Summary** | Returns to bar chart summary view |
| **● Live** button | Jumps to last 6 hours of most recent data |

### Date label
| Test | Expected |
|---|---|
| Full day view | Shows "7 Jun 2026" (no time) |
| Sub-day view (6h) | Shows "7 Jun 2026  14:00 – 20:00" |
| Multi-day view | Shows "3 Jun 2026 17:10 – 7 Jun 2026 17:10" |

### Time axis
| Test | Expected |
|---|---|
| 1h view | Tick every 5 min: 14:00, 14:05, 14:10... |
| 6h view | Tick every 30 min: 14:00, 14:30, 15:00... |
| 24h view | Tick every hour: 00:00, 01:00, 02:00... |
| Multi-day view | Date at first tick of each day (e.g. "4 Jun"), time for others ("07:00", "13:00") |
| All tick values are round | No "14:17" style ticks — always clean values |

### Drag-to-zoom (desktop)
| Test | Expected |
|---|---|
| Drag across a narrow window | Chart zooms to selection; **↩ Reset** button appears |
| Zoom snaps to round interval | Dragged window aligns to nearest 5min/15min etc. |
| Date label updates | Shows zoomed window range |
| Click **↩ Reset** | Chart returns to exactly pre-drag view; Reset button hides |
| Navigation after zoom | ← Prev / 1h / Today all work from the zoomed window |
| Load new data (← Prev) | Zoom state cleared; Reset button disappears |

### Series toggles (power graph)
| Test | Expected |
|---|---|
| Toggle off **Electric** | Blue line disappears; kW axis adapts (sole series = coloured border) |
| Toggle off **Heat Output** | Red line disappears |
| Toggle off all °C series | Right °C axis disappears entirely |
| Toggle off **Flow Rate** | Green L/min axis disappears |
| Re-enable any series | Line and axis return |
| Mode fills (Hot Water, Space Heating) | Filled background shading shows/hides correctly |
| Optional overlays via Show Detail | Inst COP, Carnot, Defrosts each add a line when enabled |

### Axes
| Test | Expected |
|---|---|
| kW axis minimum | Starts at 0 normally; goes negative only when Heat Output has genuine defrost values (< -0.5 kW) |
| °C axis | Single axis covers both flow (high) and outside (low) temps |
| °C axis adaptive | When only Flow Temp visible → axis border turns orange; "°C" label disappears |
| L/min axis | Only appears when Flow Rate series enabled; green border |
| COP axis | Cyan border, no tick numbers (tooltip shows values) |

### Show Detail section
| Test | Expected |
|---|---|
| Click **▶ Show detail** | Expands to show COP modes + stats table + advanced options |
| COP mode tabs | Click "Space heating" → stats table updates to space heating data |
| Stats table | Shows Min/Max/Mean/kWh for visible series in selected mode |
| Summary row | Shows compressor starts, defrost kWh, weighted avg flow temp |
| **Standby threshold** | Changing value updates starts/stats immediately |
| **Instantaneous COP** checkbox | Adds a cyan COP line on the chart |
| **Show defrosts** checkbox | Highlights negative heat output as red fill |
| **Carnot simulation** checkbox | Adds a dashed green Carnot heat line |
| **% of Carnot** | Requires Carnot enabled first; adds pink efficiency line |

---

## 4. Responsive / Cross-device

| Test | Expected |
|---|---|
| Full desktop (1920px) | App fills full width; chart ~520px tall |
| 1366px laptop | Chart ~520px; layout comfortable |
| Tablet (~768px) | Chart scales down; controls wrap but remain usable |
| Mobile phone (~375px) | Single column layout; buttons remain tappable |
| Mobile: secondary axes hidden | kW heat, ambient °C axes hidden; primary axes + L/min shown |
| Pinch-to-zoom (touch) | Two-finger pinch zooms power graph on X axis |

---

## 5. Dark/Light Mode

| Test | Expected |
|---|---|
| Toggle emoncms theme | App adapts automatically via CSS custom properties |
| Charts readable in dark mode | Tick labels, grid lines, borders all visible |

---

## 6. Known Data Limitations (local Docker setup)

These tests apply to the live emoncms.org setup but not the local Docker environment:
- **Live panel updating** — local data is static (imported); values won't change
- **Community Rank** — requires a full year's data on heatpumpmonitor.org
- **Today button** — shows empty chart if today is after the data import date

---

## 7. PR Readiness Checklist

- [ ] No JavaScript errors in browser console
- [ ] No PHP errors in Docker logs (`docker logs emoncms-myheatpump2-emoncms-1`)
- [ ] Works with feeds partially configured (optional feeds missing)
- [ ] Works with no DHW feed configured (space-only setup)
- [ ] Dark mode renders cleanly
- [ ] Mobile layout usable on 375px screen
- [ ] Tooltips show nearest-series highlight on both charts
- [ ] All-time stats correct (matches emoncms.org raw values)
