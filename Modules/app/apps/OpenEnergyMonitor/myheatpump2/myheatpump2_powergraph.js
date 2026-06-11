// Power graph for myheatpump2 — Chart.js multi-axis line chart
// Uses direct AJAX calls to the emoncms feed API for full control over timestamp format.

var powergraph_chart = null;
var pg_mouse_y = 0;
var pg_zoom_origin = null;  // stores view.start/end before a drag-zoom, for Reset
var pg_nearest_idx = -1;
var pg_stats_mode = 'combined';

// Optional overlays — off by default, enabled via advanced options checkboxes
var pg_opt = { inst_cop: false, defrosts: false, carnot: false, prc_carnot: false };

// Read a numeric parameter from an input element, falling back to a default
function pg_param(id, def) {
    var el = document.getElementById(id);
    if (!el) return def;
    var v = parseFloat(el.value);
    return isNaN(v) ? def : v;
}

// Series hidden by default — flow rate now shown, DHW/room/target still optional
var pg_series_hidden = {
    heatpump_dhwT:       true,
    heatpump_dhwTargetT: true,
    heatpump_targetT:    true,
    heatpump_roomT:      true,
};

// Series config — colour, axis, display label, unit
// mode:true series render as background shading, not lines
// Axis scheme:
//   y   (left,  blue   #4a9eff) — electric kW:   Electric, Immersion  (always ≥ 0)
//   y4  (left,  red    #ef4444) — heat kW:        Heat Output, Boiler  (can go negative = defrost)
//   y1  (right, orange #fb923c) — hot temps:      Flow, Return, DHW   (~20–65°C)
//   y3  (right, indigo #818cf8) — ambient temps:  Outside, Room, Target (~-20–30°C)
//   y2  (right, green  #52c785) — flow rate:      L/min
// Axis scheme (simplified — one axis per unit, like v1):
//   y   (left)  — all kW:   Electric, Heat, Immersion, Boiler
//   y1  (right) — all °C:   Flow, Return, DHW, Outside, Room, Target
//   y2  (right) — L/min:    Flow rate  (single series → coloured border)
//   yCop (right) — COP/%:   Optional overlays (single series → coloured border)
// Colours matched to v1 (Flot default palette + explicit v1 hex values).
// Flot defaults: 0=#edc240, 1=#afd8f8, 2=#cb4b4b, 3=#4da74d, 4=#9440ed
var PG_CONFIG = {
    heatpump_heat:    { colour: '#edc240', axis: 'y',    label: 'Heat Output',   unit: 'kW',    power: true  },  // Flot 0
    heatpump_elec:    { colour: '#afd8f8', axis: 'y',    label: 'Electric',      unit: 'kW',    power: true  },  // Flot 1
    immersion_elec:   { colour: '#9440ed', axis: 'y',    label: 'Immersion',     unit: 'kW',    power: true  },  // Flot 4
    boiler_heat:      { colour: '#FF5349', axis: 'y',    label: 'Boiler Heat',   unit: 'kW',    power: true  },  // v1 explicit
    heatpump_flowT:   { colour: '#cb4b4b', axis: 'y1',   label: 'Flow Temp',     unit: '°C',    power: false },  // Flot 2
    heatpump_returnT: { colour: '#4da74d', axis: 'y1',   label: 'Return Temp',   unit: '°C',    power: false },  // Flot 3
    heatpump_dhwT:    { colour: '#0080ff', axis: 'y1',   label: 'DHW Temp',      unit: '°C',    power: false },  // v1 explicit
    heatpump_outsideT:{ colour: '#c880ff', axis: 'y1',   label: 'Outside Temp',  unit: '°C',    power: false },  // v1 explicit
    heatpump_roomT:   { colour: '#555555', axis: 'y1',   label: 'Room Temp',     unit: '°C',    power: false },  // v1 used #000, softened
    heatpump_targetT: { colour: '#aaaaaa', axis: 'y1',   label: 'Target Temp',   unit: '°C',    power: false },  // v1 used #ccc
    heatpump_flowrate:{ colour: '#6d9e3f', axis: 'y2',   label: 'Flow Rate',     unit: 'L/min', power: false },  // v1 Flot 6 (approx)
    heatpump_dhw:     { colour: 'rgba(136,136,255,0.2)',  axis: 'yMode', label: 'Hot Water',     mode: true },  // v1 #88F
    heatpump_ch:      { colour: 'rgba(255,187,102,0.2)',  axis: 'yMode', label: 'Space Heating', mode: true },  // v1 #FB6
    // Optional overlay series
    inst_cop:         { colour: '#44b3e2', axis: 'yCop', label: 'Inst COP',    unit: '',   power: false },  // v1 explicit
    carnot_heat:      { colour: '#86efac', axis: 'y',    label: 'Carnot Heat', unit: 'kW', power: true  },
    prc_carnot:       { colour: '#f9a8d4', axis: 'yCop', label: '% Carnot',   unit: '%',  power: false },
};

function powergraph_load() {
    // Clear any previous drag-zoom state when loading new data
    pg_zoom_origin = null;
    var resetBtn = document.getElementById('pg-reset-zoom');
    if (resetBtn) resetBtn.style.display = 'none';

    document.getElementById('hp2-overlay').style.display = 'flex';
    document.getElementById('hp2-overlay-text').textContent = 'Loading...';

    var interval = powergraph_calc_interval(view.start, view.end);
    view.interval = interval;

    var start_s = Math.round(view.start / 1000);
    var end_s   = Math.round(view.end   / 1000);
    var average = (interval >= 60) ? 1 : 0;  // raw data for 10s/30s, averaged for 60s+

    var feeds_to_load = [
        'heatpump_dhw', 'heatpump_ch',
        'heatpump_elec', 'heatpump_heat', 'boiler_heat', 'immersion_elec',
        'heatpump_flowT', 'heatpump_returnT', 'heatpump_outsideT',
        'heatpump_roomT', 'heatpump_targetT', 'heatpump_dhwT',
        'heatpump_dhwTargetT', 'heatpump_flowrate',
    ];
    var active = feeds_to_load.filter(function(k) { return feeds[k] != undefined; });

    var pending = active.length;
    if (pending === 0) {
        document.getElementById('hp2-overlay').style.display = 'none';
        return;
    }

    active.forEach(function(key) {
        $.ajax({
            url: path + 'feed/data.json',
            data: { id: feeds[key].id, start: start_s, end: end_s, interval: interval, average: average, apikey: apikey },
            dataType: 'json',
            success: function(d) {
                data[key] = Array.isArray(d) ? remove_null_values(d, interval) : [];
                if (--pending === 0) on_loaded();
            },
            error: function() {
                data[key] = [];
                if (--pending === 0) on_loaded();
            }
        });
    });

    function on_loaded() {
        // Forward-fill nulls in target temperature feeds
        ['heatpump_targetT', 'heatpump_dhwTargetT'].forEach(function(key) {
            if (!data[key] || !data[key].length) return;
            var last = null;
            data[key].forEach(function(pt) {
                if (pt[1] !== null) last = pt[1];
                else if (last !== null) pt[1] = last;
            });
        });

        process_error_data();
        process_aux();
        calculate_window_cops();
        process_stats();
        pg_compute_optional();  // compute inst COP, Carnot etc. from loaded data

        document.getElementById('hp2-overlay').style.display = 'none';
        powergraph_draw();
        update_pg_live_badge();
    }
}

function powergraph_calc_interval(start_ms, end_ms) {
    // Target ~1000-1200 data points per load, matching v1's view.calc_interval(1200).
    // emoncms.org stores data at 10s resolution — use that for short windows.
    var seconds = (end_ms - start_ms) / 1000;
    if (seconds <= 5400)          return 10;   // ≤90min → 10s (~540 pts max)
    if (seconds <= 3 * 3600)      return 30;   // ≤3h   → 30s (~360 pts)
    if (seconds <= 86400)         return 60;   // ≤24h → 60s  (~1440 pts)
    if (seconds <= 86400 * 3)     return 120;  // ≤3d  → 2min
    if (seconds <= 86400 * 7)     return 300;  // ≤7d  → 5min
    if (seconds <= 86400 * 14)    return 600;  // ≤14d → 10min
    return 1800;
}

// Returns { unit, step } for Chart.js time scale — targets ~6 clean clock-aligned ticks.
// Steps are "nice" fractions of an hour/day so they always land on round numbers.
function powergraph_time_tick(start_ms, end_ms) {
    var mins = (end_ms - start_ms) / 60000;
    if (mins <=  12) return { unit: 'minute', step:  2 };  // ≤12min  → every 2min
    if (mins <=  30) return { unit: 'minute', step:  5 };  // ≤30min  → every 5min
    if (mins <=  60) return { unit: 'minute', step: 10 };  // ≤1h     → every 10min
    if (mins <=  90) return { unit: 'minute', step: 15 };  // ≤90min  → every 15min
    if (mins <= 180) return { unit: 'minute', step: 30 };  // ≤3h     → every 30min
    if (mins <= 360) return { unit: 'hour',   step:  1 };  // ≤6h     → every 1hr
    if (mins <= 720) return { unit: 'hour',   step:  2 };  // ≤12h    → every 2hr
    if (mins <=1440) return { unit: 'hour',   step:  4 };  // ≤24h    → every 4hr
    if (mins <=4320) return { unit: 'hour',   step: 12 };  // ≤3d     → every 12hr
    if (mins <=10080)return { unit: 'day',    step:  2 };  // ≤7d     → every 2 days
    return                   { unit: 'day',   step:  3 };
}

function powergraph_x_step_ms(start_ms, end_ms) {
    // Returns a tick step in milliseconds so ticks always land on round clock values.
    // Breakpoints chosen so at most ~10 ticks appear across the chart width:
    //   ≤15 min → every 1 min | ≤1h → every 5 min | ≤8h → every 30 min | ≤24h → every 1h | etc.
    var mins = (end_ms - start_ms) / 60000;
    if (mins <= 15)    return 1   * 60000;   // every 1 min
    if (mins <= 30)    return 2   * 60000;   // every 2 min
    if (mins <= 60)    return 5   * 60000;   // every 5 min
    if (mins <= 120)   return 10  * 60000;   // every 10 min
    if (mins <= 240)   return 15  * 60000;   // every 15 min
    if (mins <= 480)   return 30  * 60000;   // every 30 min
    if (mins <= 1440)  return 60  * 60000;   // every 1 hour
    if (mins <= 4320)  return 180 * 60000;   // every 3 hours
    if (mins <= 10080) return 360 * 60000;   // every 6 hours
    return              1440 * 60000;         // every 1 day
}

function powergraph_draw() {
    var datasets    = [];
    var all_series  = [];   // all series including hidden ones (for toggles/legend)

    // Collect all potentially visible series keys (in render order)
    var mode_keys = ['heatpump_dhw', 'heatpump_ch'];
    var line_keys = [
        'heatpump_elec', 'heatpump_heat', 'boiler_heat', 'immersion_elec',
        'heatpump_flowT', 'heatpump_returnT', 'heatpump_outsideT',
        'heatpump_roomT', 'heatpump_targetT', 'heatpump_dhwT',
    ];
    if (show_flow_rate) line_keys.push('heatpump_flowrate');

    // Use config.app (not the live feeds object) to determine which series are configured.
    // feeds[k] can become undefined during live updates when a feed has no recent value,
    // which would cause toggle buttons to disappear. config.app[k].value never changes.
    function is_configured(k) { return config.app[k] && config.app[k].value; }

    var configured_modes = mode_keys.filter(is_configured);
    var configured_lines = line_keys.filter(is_configured);
    all_series = configured_modes.concat(configured_lines);

    // Filter further to keys that have data in this window — determines what actually renders.
    var present_modes = configured_modes.filter(function(k) { return data[k] && data[k].length; });
    var present_lines = configured_lines.filter(function(k) { return data[k] && data[k].length; });

    // --- Mode fill datasets (behind lines, only when not hidden) ---
    present_modes.forEach(function(key) {
        if (pg_series_hidden[key]) return;
        var cfg = PG_CONFIG[key];
        var pts = data[key].map(function(d) {
            return { x: d[0], y: (d[1] && d[1] !== 0) ? 1 : 0 };
        });
        datasets.push({
            label: cfg.label, data: pts, yAxisID: 'yMode',
            type: 'line', fill: true,
            backgroundColor: cfg.colour, borderColor: 'transparent', borderWidth: 0,
            pointRadius: 0, stepped: true, tension: 0, _key: key, _mode: true,
        });
    });

    // --- Line datasets ---
    // Electric consumption feeds (heatpump_elec, immersion_elec) should never be
    // negative — clamp to 0. Negative values are sensor noise or export data.
    // Heat output CAN go negative (defrost cycles) so that is NOT clamped.
    var elec_keys = { heatpump_elec: true, immersion_elec: true };

    present_lines.forEach(function(key) {
        var cfg = PG_CONFIG[key];
        var pts = data[key].map(function(d) {
            var val = d[1];
            // Electric never goes negative (sensor noise / export) — always clamp
            if (val !== null && elec_keys[key] && val < 0) val = 0;
            // Heat output only goes negative during defrosts. When the defrosts
            // option is off (default), clamp to 0 to keep the axis clean.
            if (val !== null && (key === 'heatpump_heat' || key === 'boiler_heat') && val < 0 && !pg_opt.defrosts) val = 0;
            if (val !== null && cfg.power) val = val / 1000;
            return { x: d[0], y: val };
        });
        datasets.push({
            label: cfg.label, data: pts, yAxisID: cfg.axis,
            type: 'line',
            // Power series (kW) get a shaded fill under the line — same as v1.
            // Temperature and other series stay as plain lines (fill on a temp curve
            // is visually meaningless and obscures other series).
            fill:            cfg.power ? 'origin' : false,
            borderColor:     cfg.colour,
            backgroundColor: cfg.power ? cfg.colour + '38' : cfg.colour + '18',
            // Power series: thin line (1px) — the fill is the dominant visual, matching v1's lineWidth:0.5
            // Temperature/other series: thicker line (2px) — matching v1's Flot default lineWidth:2
            borderWidth: cfg.power ? 1 : 2,
            pointRadius: 0, pointHoverRadius: 4, tension: 0,
            hidden: !!pg_series_hidden[key],
            _key: key, _unit: cfg.unit || '',
        });
    });

    var ctx = document.getElementById('hp2-chart');
    if (!ctx) return;

    var hasFlow = present_lines.indexOf('heatpump_flowrate') > -1 && !pg_series_hidden['heatpump_flowrate'];

    // y = all kW series
    var anyYVisible = ['heatpump_elec','immersion_elec','heatpump_heat','boiler_heat'].some(function(k) {
        return present_lines.indexOf(k) > -1 && !pg_series_hidden[k];
    });

    // y1 = all temperature series (hot + ambient on one shared axis)
    var y1_keys = ['heatpump_flowT','heatpump_returnT','heatpump_dhwT',
                   'heatpump_outsideT','heatpump_roomT','heatpump_targetT'];
    var y1_visible = y1_keys.filter(function(k) {
        return present_lines.indexOf(k) > -1 && !pg_series_hidden[k];
    });
    var anyY1Visible = y1_visible.length > 0;
    // Single-series mode: adopt that series' colour + drop label (like L/min, COP)
    var y1_solo = y1_visible.length === 1 ? PG_CONFIG[y1_visible[0]].colour : null;

    // Same for kW axis
    var y_keys = ['heatpump_elec','immersion_elec','heatpump_heat','boiler_heat'];
    var y_visible_list = y_keys.filter(function(k) {
        return present_lines.indexOf(k) > -1 && !pg_series_hidden[k];
    });
    var y_solo = y_visible_list.length === 1 ? PG_CONFIG[y_visible_list[0]].colour : null;

    // kW axis minimum:
    // - Default (defrosts hidden): always 0 — keeps axis clean and temperatures above zero
    // - Defrosts enabled: allow negative values so defrost dips are visible
    // Electric is clamped to 0 earlier so can never trigger a negative axis.
    var kw_min = pg_opt.defrosts ? undefined : 0;

    // Shared closure variable: y captures its final min in afterDataLimits;
    // y1 reads it to extend its minimum so temperatures sit above the kW zero line
    // (only matters when defrosts are on and the kW axis dips below 0).
    var _kw_min_captured = null;

    var x_step_ms = powergraph_x_step_ms(view.start, view.end);
    var x_axis_min = Math.floor(view.start / x_step_ms) * x_step_ms;
    var x_axis_max = Math.ceil(view.end   / x_step_ms) * x_step_ms;
    var x_tick     = powergraph_time_tick(x_axis_min, x_axis_max);
    var multi_day  = (view.end - view.start) > DAY;
    var PG_MONTHS  = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    // For multi-day views, track which ticks are the first of each local day
    var pg_day_ticks = {};
    (function() {
        for (var t = x_axis_min; t <= x_axis_max; t += x_step_ms) {
            var d = new Date(t);
            var key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
            if (!pg_day_ticks[key]) pg_day_ticks[key] = t;
        }
    })();

    // Responsive: on small screens hide secondary axes to reclaim horizontal space
    var chart_el = document.getElementById('hp2-chart');
    var chart_w = chart_el ? chart_el.parentElement.offsetWidth : 600;
    var is_mobile = chart_w < 500;
    // Must be defined BEFORE options so yCop.display is evaluated correctly
    var anyCopAxis = pg_opt.inst_cop || pg_opt.prc_carnot;

    var options = {
        animation: false, responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        onHover: function(event) {
            if (event.native) pg_mouse_y = event.native.offsetY;
        },
        plugins: {
            legend: { display: false },
            zoom: {
                zoom: {
                    wheel:  { enabled: false },
                    drag:   {
                        enabled: true,
                        backgroundColor: 'rgba(59,130,246,0.08)',
                        borderColor:     'rgba(59,130,246,0.5)',
                        borderWidth: 1,
                    },
                    pinch: { enabled: true },
                    mode:  'x',
                    onZoomComplete: function(ctx) {
                        var s = ctx.chart.scales.x;
                        if (!pg_zoom_origin) {
                            pg_zoom_origin = { start: view.start, end: view.end };
                        }
                        var step_ms = powergraph_x_step_ms(s.min, s.max);
                        view.start = Math.floor(s.min / step_ms) * step_ms;
                        view.end   = Math.ceil(s.max  / step_ms) * step_ms;
                        powergraph_update_date_label();
                        var btn = document.getElementById('pg-reset-zoom');
                        if (btn) btn.style.display = '';

                        // Use raw zoom coords (not snapped) so axis-boundary rounding doesn't
                        // push a sub-90min zoom over the 10s threshold.
                        var new_interval = powergraph_calc_interval(s.min, s.max);
                        if (new_interval < view.interval) {
                            powergraph_load();
                            return;
                        }

                        // Defer draw to next tick — destroying the chart from within its own
                        // onZoomComplete callback leaves it in a bad state mid-callback.
                        setTimeout(powergraph_draw, 0);
                    }
                },
                pan: { enabled: false }
            },
            tooltip: {
                mode: 'index',
                intersect: false,
                // Strip out mode fills, hidden series, and null data points BEFORE sorting.
                // This means dataPoints only contains valid visible items,
                // making the sort reliable and nearest = dataPoints[0] always correct.
                filter: function(item) {
                    var ds = item.chart.data.datasets[item.datasetIndex];
                    if (!ds || ds._mode || ds.hidden) return false;
                    return item.raw !== null && item.raw !== undefined
                        && item.raw.y !== null && item.raw.y !== undefined
                        && !isNaN(item.element.y);
                },
                itemSort: function(a, b) {
                    var da = Math.abs(a.element.y - pg_mouse_y);
                    var db = Math.abs(b.element.y - pg_mouse_y);
                    return da - db;
                },
                callbacks: {
                    title: function(items) {
                        if (!items.length) return '';
                        var ts = items[0].parsed.x;  // ms timestamp (works for both linear and time scale)
                        var d = new Date(ts);
                        return d.getDate() + ' ' + PG_MONTHS[d.getMonth()] + ' ' + d.getFullYear()
                            + '  ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
                    },
                    beforeBody: function(items) {
                        pg_nearest_idx = items.length ? items[0].datasetIndex : -1;
                    },
                    label: function(ctx) {
                        var val = ctx.raw.y;
                        var unit = ctx.dataset._unit || '';
                        var formatted = val.toFixed(unit === '°C' ? 1 : 2) + ' ' + unit;
                        var nearest = ctx.datasetIndex === pg_nearest_idx;
                        return (nearest ? '▶ ' : '    ') + ctx.dataset.label + ': ' + formatted;
                    },
                    labelTextColor: function(ctx) {
                        return ctx.datasetIndex === pg_nearest_idx ? '#ffffff' : 'rgba(255,255,255,0.65)';
                    },
                    labelColor: function(ctx) {
                        var c = ctx.dataset.borderColor || '#888';
                        return { borderColor: c, backgroundColor: c };
                    }
                }
            }
        },
        scales: {
            x: {
                type: 'time',
                min: x_axis_min,
                max: x_axis_max,
                time: { unit: x_tick.unit },
                adapters: { date: {} },
                ticks: {
                    color: '#9ca3af',
                    maxRotation: 0,
                    stepSize: x_tick.step,
                    // type:'time' passes a formatted string as val — use ticks[index].value for raw ms
                    callback: function(val, index, ticks) {
                        var ts = ticks[index] ? ticks[index].value : val;
                        var d = new Date(ts);
                        // Day boundary (midnight) → show date; anything else → show time
                        if (d.getHours() === 0 && d.getMinutes() === 0) {
                            return d.getDate() + ' ' + PG_MONTHS[d.getMonth()];
                        }
                        return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
                    }
                },
                grid: { color: 'rgba(128,128,128,0.08)' }
            },
            y: {
                // kW — grey+label when shared; coloured border+no label when solo
                type: 'linear', position: 'left',
                display: anyYVisible,
                min: kw_min,
                title: { display: !y_solo && !is_mobile, text: 'kW', color: '#9ca3af', font: { size: 10 } },
                ticks: { color: '#9ca3af', font: { size: is_mobile ? 9 : 11 } },
                grid:  { color: 'rgba(128,128,128,0.08)' },
                border: { color: y_solo || '#9ca3af', width: y_solo ? 2 : 1 }
            },
            y1: {
                // °C — grey+label when shared; coloured border+no label when solo.
                type: 'linear', position: 'right',
                display: anyY1Visible,
                title: { display: !y1_solo && !is_mobile, text: '°C', color: '#9ca3af', font: { size: 10 } },
                ticks: { color: '#9ca3af', font: { size: is_mobile ? 9 : 11 } },
                grid:  { drawOnChartArea: false },
                border: { color: y1_solo || '#9ca3af', width: y1_solo ? 2 : 1 }
            },
            y2: {
                // L/min — single series: coloured border is sufficient, no label needed
                type: 'linear', position: 'right', display: hasFlow,
                title: { display: false },
                ticks: { color: '#9ca3af' },
                grid:  { drawOnChartArea: false },
                border: { color: '#52c785', width: 2 }
            },
            yMode: {
                type: 'linear', position: 'left', display: false, min: 0, max: 1,
                grid: { drawOnChartArea: false }
            },
            yCop: {
                // COP/% — cyan border identifies it; tick numbers hidden (use tooltip for values)
                type: 'linear', position: 'right',
                display: anyCopAxis && !is_mobile,
                title: { display: false },
                ticks: { display: false },
                grid: { drawOnChartArea: false },
                border: { color: '#22d3ee', width: 2 }
            }
        }
    };

    // --- Optional overlay series (appended after standard series) ---
    function push_opt(key, pts, extra) {
        var cfg = PG_CONFIG[key];
        if (!cfg || !pts || !pts.length) return;
        datasets.push(Object.assign({
            label: cfg.label, data: pts, yAxisID: cfg.axis,
            type: 'line', fill: false,
            borderColor: cfg.colour, backgroundColor: cfg.colour + '18',
            borderWidth: 1.5, pointRadius: 0, tension: 0,
            hidden: false, _key: key, _unit: cfg.unit || '',
        }, extra || {}));
        all_series.push(key);
    }

    if (pg_opt.inst_cop && data['inst_cop'] && data['inst_cop'].length) {
        push_opt('inst_cop', data['inst_cop'].map(function(d) { return { x: d[0], y: d[1] }; }));
    }
    if (pg_opt.carnot && data['carnot_heat'] && data['carnot_heat'].length) {
        push_opt('carnot_heat', data['carnot_heat'].map(function(d) {
            return { x: d[0], y: d[1] !== null ? d[1] / 1000 : null };
        }), { borderDash: [5, 3] });
    }
    if (pg_opt.prc_carnot && data['prc_carnot'] && data['prc_carnot'].length) {
        push_opt('prc_carnot', data['prc_carnot'].map(function(d) { return { x: d[0], y: d[1] }; }));
    }
    if (pg_opt.defrosts && data['heatpump_heat'] && data['heatpump_heat'].length) {
        var def_pts = data['heatpump_heat'].map(function(d) {
            var v = d[1]; return { x: d[0], y: (v !== null && v < 0) ? v / 1000 : null };
        });
        datasets.push({
            label: 'Defrosts', data: def_pts, yAxisID: 'y4',
            type: 'line', fill: { target: 'origin', below: 'rgba(239,68,68,0.25)' },
            borderColor: 'rgba(239,68,68,0)', borderWidth: 0,
            pointRadius: 0, tension: 0, hidden: false, _key: 'defrosts', _unit: 'kW',
        });
    }

    if (powergraph_chart) {
        powergraph_chart.data.datasets = datasets;
        powergraph_chart.options = options;
        powergraph_chart.update('none');
    } else {
        powergraph_chart = new Chart(ctx, { type: 'line', data: { datasets: datasets }, options: options });
    }

    powergraph_build_toggles(all_series);
    document.getElementById('hp2-series-toggles').style.display = '';

    // Update date range label
    powergraph_update_date_label();

    // Update stats table and summary row
    powergraph_update_stats();
    powergraph_update_summary();

    // Show stats section
    var statsSection = document.getElementById('hp2-stats-section');
    if (statsSection) statsSection.style.display = '';
}

var AXIS_LABELS = { y: 'kW', y1: '°C', y2: 'L/min', yCop: '', yMode: '' };

function powergraph_build_toggles(series) {
    var container = document.getElementById('hp2-series-toggles');
    if (!container) return;
    var html = '';
    series.forEach(function(key) {
        var cfg = PG_CONFIG[key];
        if (!cfg) return;
        var colour  = cfg.mode ? cfg.colour.replace('0.2', '0.85') : cfg.colour;
        var hidden  = !!pg_series_hidden[key];
        var axis_lbl = AXIS_LABELS[cfg.axis] || '';
        html += '<button class="hp2-toggle-btn' + (hidden ? ' hp2-off' : '') + '" data-series="' + key + '" '
            + 'title="Click to show/hide" '
            + 'style="border-color:' + colour + '">'
            + '<span class="hp2-toggle-dot" style="background:' + colour + '"></span>'
            + '<span class="hp2-toggle-label">' + cfg.label + '</span>'
            + '<span class="hp2-toggle-axis">' + axis_lbl + '</span>'
            + '</button>';
    });
    container.innerHTML = html;

    container.querySelectorAll('.hp2-toggle-btn').forEach(function(btn) {
        btn.addEventListener('click', function() {
            var key = this.dataset.series;
            pg_series_hidden[key] = !pg_series_hidden[key];
            // Always do a full redraw — consistent behaviour for both line and mode series
            powergraph_draw();
        });
    });
}

// Compute all optional overlay data from the already-loaded raw feed data.
// Called after every data load. Cheap array maps — no API calls.
function pg_compute_optional() {
    var sp     = pg_param('starting_power', 150);
    var copMin = pg_param('inst_cop_min', 0.5);
    var copMax = pg_param('inst_cop_max', 10.0);
    var cOff   = pg_param('carnot_condensing', 2);
    var eOff   = pg_param('carnot_evaporator', -6);
    var factor = pg_param('carnot_factor', 0.47);

    // Instantaneous COP
    data['inst_cop'] = [];
    if (data['heatpump_elec'] && data['heatpump_heat']) {
        data['heatpump_elec'].forEach(function(pt, i) {
            var elec = pt[1];
            var heat = data['heatpump_heat'][i] ? data['heatpump_heat'][i][1] : null;
            var cop = null;
            if (elec !== null && elec > 0 && heat !== null) {
                cop = heat / elec;
                if (cop < copMin || cop > copMax) cop = null;
            }
            data['inst_cop'].push([pt[0], cop]);
        });
    }

    // Carnot simulation + % Carnot
    data['carnot_heat'] = [];
    data['prc_carnot']  = [];
    if (data['heatpump_elec'] && data['heatpump_flowT'] && data['heatpump_outsideT']) {
        data['heatpump_elec'].forEach(function(pt, i) {
            var elec    = pt[1];
            var flowT   = data['heatpump_flowT'][i]    ? data['heatpump_flowT'][i][1]    : null;
            var outsideT= data['heatpump_outsideT'][i] ? data['heatpump_outsideT'][i][1] : null;
            var heat    = data['heatpump_heat'] && data['heatpump_heat'][i] ? data['heatpump_heat'][i][1] : null;
            var carnot = null, prc = null;
            if (elec !== null && flowT !== null && outsideT !== null) {
                var cond = flowT   + cOff + 273.15;
                var evap = outsideT + eOff + 273.15;
                var dt   = cond - evap;
                if (dt > 0 && elec > 0) {
                    var cop_c = cond / dt;
                    carnot = elec * cop_c * factor;
                    if (heat !== null && carnot > 0 && elec >= sp) {
                        prc = (heat / (elec * cop_c)) * 100;
                        if (prc < 0 || prc > 150) prc = null;
                    }
                }
            }
            data['carnot_heat'].push([pt[0], carnot]);
            data['prc_carnot'].push([pt[0], prc]);
        });
    }
}

// Recompute optional data then redraw (called when advanced option params change)
function pg_recompute_draw() {
    pg_compute_optional();
    powergraph_draw();
    powergraph_update_stats();
}

function powergraph_sync_active_button() {
    // Clear all time button highlights, then re-apply only if current view matches a button exactly
    document.querySelectorAll('[data-pgtime],[data-pgday]').forEach(function(b) {
        b.classList.remove('active');
    });

    // Check "Today" button (midnight → midnight today)
    var d = new Date(); d.setHours(0,0,0,0);
    var today_start = d.getTime();
    if (Math.abs(view.start - today_start) < 60000 && Math.abs(view.end - (today_start + DAY)) < 60000) {
        var todayBtn = document.querySelector('[data-pgday="0"]');
        if (todayBtn) todayBtn.classList.add('active');
        return;
    }

    // Check window buttons (1h, 6h, 7d, 30d) — anchored to current view.end
    document.querySelectorAll('[data-pgtime]').forEach(function(b) {
        var hours = parseInt(b.dataset.pgtime);
        if (Math.abs(view.start - (view.end - hours * HOUR)) < 60000) {
            b.classList.add('active');
        }
    });
}

function powergraph_update_date_label() {
    var el = document.getElementById('pg-date-label');
    if (!el) return;
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var s = new Date(view.start), e = new Date(view.end - 1);
    var fmtDate = function(d) {
        return d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
    };
    var fmtDateTime = function(d) {
        return fmtDate(d) + ' ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
    };
    // Full calendar day: show just the date, no times
    var isFullDay = (view.end - view.start) === DAY
        && s.getHours() === 0 && s.getMinutes() === 0;
    if (isFullDay) {
        el.textContent = fmtDate(s);
    } else if (s.toDateString() === e.toDateString()) {
        // Same day, partial window: show date + time range
        el.textContent = fmtDate(s) + '  ' + String(s.getHours()).padStart(2,'0') + ':' + String(s.getMinutes()).padStart(2,'0')
            + ' – ' + String(e.getHours()).padStart(2,'0') + ':' + String(e.getMinutes()).padStart(2,'0');
    } else {
        // Multi-day: show start date/time – end date/time
        el.textContent = fmtDateTime(s) + ' – ' + fmtDateTime(e);
    }
}

// Map from stats mode keys to the process_stats() category names
var PG_MODE_MAP = {
    combined:      'combined',
    when_running:  'when_running',
    space_heating: 'space_heating',
    water_heating: 'water_heating',
};

function powergraph_update_summary() {
    var sp = pg_param('starting_power', 150);
    var p2kwh = view.interval / 3600000;  // interval (seconds) → kWh per Watt

    // Compressor starts
    var starts = 0, state = null;
    if (data['heatpump_elec']) {
        data['heatpump_elec'].forEach(function(pt) {
            if (pt[1] === null) return;
            var prev = state; state = pt[1] >= sp ? 1 : 0;
            if (prev === 0 && state === 1) starts++;
        });
    }
    var hours = data['heatpump_elec'] ? data['heatpump_elec'].length * view.interval / 3600 : 0;
    var el = document.getElementById('hp2-starts'); if (el) el.textContent = starts;
    el = document.getElementById('hp2-starts-hr'); if (el) el.textContent = hours > 0 ? (starts / hours).toFixed(1) : '—';

    // Defrosts / heat lost
    var defrost_kwh = 0, total_heat = 0;
    if (data['heatpump_heat']) {
        data['heatpump_heat'].forEach(function(pt) {
            var h = pt[1]; if (h === null) return;
            if (h < 0) defrost_kwh += (-h) * p2kwh;
            else total_heat += h * p2kwh;
        });
    }
    var defrost_prc = (total_heat + defrost_kwh) > 0 ? (100 * defrost_kwh / (total_heat + defrost_kwh)) : 0;
    el = document.getElementById('hp2-defrost-kwh'); if (el) el.textContent = defrost_kwh.toFixed(3);
    el = document.getElementById('hp2-defrost-prc'); if (el) el.textContent = defrost_prc.toFixed(1);

    // Weighted average flow temp (by heat output)
    var heat_sum = 0, flowT_sum = 0;
    if (data['heatpump_flowT'] && data['heatpump_heat']) {
        data['heatpump_flowT'].forEach(function(pt, i) {
            var fT = pt[1], h = data['heatpump_heat'][i] ? data['heatpump_heat'][i][1] : null;
            if (fT !== null && h !== null && h > 0) { flowT_sum += fT * h; heat_sum += h; }
        });
    }
    el = document.getElementById('hp2-waft');
    if (el) el.textContent = heat_sum > 0 ? (flowT_sum / heat_sum).toFixed(1) + ' °C' : '—';
}

function powergraph_update_stats() {
    // Update COP values for all modes
    var mode_cop = {
        combined:      cop_stats && cop_stats.combined,
        when_running:  cop_stats && cop_stats.when_running,
        space_heating: cop_stats && cop_stats.space_heating,
        water_heating: cop_stats && cop_stats.water_heating,
    };
    for (var m in mode_cop) {
        var el = document.getElementById('cop-' + m);
        if (!el) continue;
        var mc = mode_cop[m];
        if (mc && mc.elec_kwh > 0) {
            el.textContent = (mc.heat_kwh / mc.elec_kwh).toFixed(2);
        } else {
            el.textContent = '—';
        }
    }

    // Stats table for the selected mode
    powergraph_render_stats_table(pg_stats_mode);
}

function powergraph_render_stats_table(mode) {
    var tbody = document.getElementById('hp2-stats-rows');
    if (!tbody) return;

    var cat = PG_MODE_MAP[mode] || 'combined';
    var mode_stats = stats && stats[cat];

    var feed_meta = [
        { key: 'heatpump_elec',    name: 'HP Electric',    unit: 'W',    dp: 0 },
        { key: 'heatpump_heat',    name: 'Heat Output',    unit: 'W',    dp: 0 },
        { key: 'heatpump_flowT',   name: 'Flow Temp',      unit: '°C',   dp: 1 },
        { key: 'heatpump_returnT', name: 'Return Temp',    unit: '°C',   dp: 1 },
        { key: 'heatpump_outsideT',name: 'Outside Temp',   unit: '°C',   dp: 1 },
        { key: 'heatpump_roomT',   name: 'Room Temp',      unit: '°C',   dp: 1 },
        { key: 'heatpump_flowrate',name: 'Flow Rate',      unit: '',     dp: 2 },
        { key: 'heatpump_dhwT',    name: 'DHW Temp',       unit: '°C',   dp: 1 },
    ];

    var rows = '';
    feed_meta.forEach(function(f) {
        if (!data[f.key] || !data[f.key].length) return;
        if (pg_series_hidden[f.key]) return;

        var s = mode_stats && mode_stats[f.key];
        var colour = PG_CONFIG[f.key] ? PG_CONFIG[f.key].colour : '#888';

        var minStr = '—', maxStr = '—', meanStr = '—', kwhStr = '—';

        if (s && s.mean !== null) {
            minStr  = s.minval  !== null ? s.minval.toFixed(f.dp)  + ' ' + f.unit : '—';
            maxStr  = s.maxval  !== null ? s.maxval.toFixed(f.dp)  + ' ' + f.unit : '—';
            meanStr = s.mean    !== null ? s.mean.toFixed(f.dp)    + ' ' + f.unit : '—';
            kwhStr  = s.kwh     !== null ? s.kwh.toFixed(2) + ' kWh' : '—';
        } else if (data[f.key] && data[f.key].length) {
            // fallback: compute from raw data if stats not populated for this mode
            var vals = data[f.key].map(function(d){return d[1];}).filter(function(v){return v!==null;});
            if (vals.length) {
                var mn = vals.reduce(function(a,b){return Math.min(a,b);});
                var mx = vals.reduce(function(a,b){return Math.max(a,b);});
                var me = vals.reduce(function(a,b){return a+b;}) / vals.length;
                minStr  = mn.toFixed(f.dp) + ' ' + f.unit;
                maxStr  = mx.toFixed(f.dp) + ' ' + f.unit;
                meanStr = me.toFixed(f.dp) + ' ' + f.unit;
                if (f.unit === 'W') kwhStr = ((me * vals.length * view.interval) / 3600000).toFixed(2) + ' kWh';
            }
        }

        rows += '<tr>'
            + '<td><span class="hp2-stats-dot" style="background:' + colour + '"></span>' + f.name + '</td>'
            + '<td>' + minStr  + '</td>'
            + '<td>' + maxStr  + '</td>'
            + '<td>' + meanStr + '</td>'
            + '<td>' + kwhStr  + '</td>'
            + '</tr>';
    });

    tbody.innerHTML = rows || '<tr><td colspan="5" style="text-align:center;color:var(--hp2-text-muted)">No data for this mode</td></tr>';
}

function update_pg_live_badge() {
    var badge = document.getElementById('pg-live');
    if (!badge) return;
    badge.style.display = (view.end > Date.now() - 5 * 60000) ? '' : 'none';
}
