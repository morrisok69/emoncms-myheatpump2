// Bar graph for myheatpump2 — Chart.js with Day/Week/Month aggregation
// Fetches pre-processed daily data from the myheatpump2 API endpoint.

var bargraph_chart = null;
var bg_show_labels = false;
var bg_mouse_y = 0;
var bg_nearest_idx = -1;

// Custom plugin: draws value labels on bars and line points.
// Bar strategy: tall bars → label INSIDE (below top edge) so it doesn't clash with
// line labels outside. Short bars → label above as usual.
// Line strategy: direction-aware (above when going down, below when going up).
var bg_labels_plugin = {
    id: 'bgLabels',
    afterDatasetsDraw: function(chart) {
        if (!bg_show_labels) return;
        var ctx2 = chart.ctx;
        var INSIDE_THRESHOLD = 28;
        var LABEL_GAP = 14;
        // Scale font with number of bars: fewer bars = more room = bigger text
        var nBars = chart.data.labels ? chart.data.labels.length : 30;
        var fontSize = nBars <= 7 ? 12 : nBars <= 14 ? 11 : nBars <= 20 ? 10 : 9;

        // Track drawn label Y positions per rounded-x to avoid collisions between series
        var drawn = {};

        chart.data.datasets.forEach(function(dataset, di) {
            if (dataset.hidden) return;
            var meta = chart.getDatasetMeta(di);
            if (!meta.visible) return;
            var isLine = dataset.type === 'line';
            var isCop  = dataset.label === 'COP';

            ctx2.save();
            ctx2.font = 'bold ' + fontSize + 'px -apple-system, BlinkMacSystemFont, sans-serif';
            ctx2.textAlign = 'center';

            meta.data.forEach(function(el, i) {
                var val = dataset.data[i];
                if (val === null || val === undefined || val <= 0) return;
                var label = isCop ? val.toFixed(2) : val.toFixed(1);
                var lx = el.x, ly, baseline, inside = false;

                if (isLine) {
                    // Direction-aware: put label on the open side of the line
                    var nextVal = i < dataset.data.length - 1 ? dataset.data[i + 1] : null;
                    var prevVal = i > 0 ? dataset.data[i - 1] : null;
                    var goingUp = (nextVal !== null && nextVal > val)
                               || (nextVal === null && prevVal !== null && prevVal < val);
                    baseline = goingUp ? 'top' : 'bottom';
                    ly = goingUp ? el.y + 13 : el.y - 13;
                } else {
                    // Bar: go inside if bar is tall enough
                    var barH = (el.base !== undefined ? el.base : chart.scales.y.getPixelForValue(0)) - el.y;
                    if (barH >= INSIDE_THRESHOLD) {
                        baseline = 'top';
                        ly = el.y + 4;   // just inside the top edge
                        inside = true;
                    } else {
                        baseline = 'bottom';
                        ly = el.y - 3;   // just above the bar
                    }
                }

                // Collision guard: skip if another label is within LABEL_GAP at same x
                var xKey = Math.round(lx / 2) * 2;
                if (!drawn[xKey]) drawn[xKey] = [];
                var blocked = drawn[xKey].some(function(ey) { return Math.abs(ly - ey) < LABEL_GAP; });
                if (blocked) return;  // skip — too close to an already-drawn label at this x
                drawn[xKey].push(ly);

                // White knockout then coloured text
                var textColour = inside ? '#fff' : (dataset.borderColor || '#555');
                ctx2.textBaseline = baseline;
                ctx2.strokeStyle = inside ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.9)';
                ctx2.lineWidth = inside ? 2 : 3;
                ctx2.lineJoin = 'round';
                ctx2.fillStyle = textColour;
                ctx2.strokeText(label, lx, ly);
                ctx2.fillText(label, lx, ly);
            });
            ctx2.restore();
        });
    }
};
var daily_data = [];           // raw array of daily row objects (parsed CSV)
var daily_fields = [];         // CSV column names
var bargraph_start = 0;
var bargraph_end = 0;
var last_bargraph_start = 0;
var last_bargraph_end = 0;
var bargraph_agg = 'day';      // 'day', 'week', 'month'
var bargraph_mode = 'combined';
var bg_series_hidden = { 3: true };  // outside temp off by default

// Column name shortcuts per mode
var BG_MODE_ELEC  = { combined:'combined_elec_kwh', running:'running_elec_kwh', space:'space_elec_kwh', water:'water_elec_kwh', cooling:'cooling_elec_kwh' };
var BG_MODE_HEAT  = { combined:'combined_heat_kwh', running:'running_heat_kwh', space:'space_heat_kwh', water:'water_heat_kwh', cooling:'cooling_heat_kwh' };
var BG_MODE_COP   = { combined:'combined_cop',       running:'running_cop',      space:'space_cop',      water:'water_cop',      cooling:'cooling_cop'      };

var BG_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

var BG_FULLMONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

function bargraph_date_label(start_ms, end_ms) {
    // Use server_date so labels show the server-timezone date regardless of browser tz
    var s = server_date(start_ms), e = server_date(end_ms - 1);
    var label;

    if (bg_period_type === 'month') {
        label = BG_FULLMONTHS[s.getUTCMonth()] + ' ' + s.getUTCFullYear();

    } else if (bg_period_type === 'week') {
        if (s.getUTCMonth() === e.getUTCMonth()) {
            label = s.getUTCDate() + ' – ' + e.getUTCDate() + ' ' + BG_MONTHS[s.getUTCMonth()] + ' ' + s.getUTCFullYear();
        } else {
            label = s.getUTCDate() + ' ' + BG_MONTHS[s.getUTCMonth()] + ' – ' + e.getUTCDate() + ' ' + BG_MONTHS[e.getUTCMonth()] + ' ' + e.getUTCFullYear();
        }

    } else if (bg_period_type === 'year') {
        label = s.getUTCFullYear().toString();

    } else if (bg_period_type === 'window' && bargraph_agg === 'year') {
        label = 'All time';

    } else if (bg_period_type === '3m') {
        if (s.getUTCFullYear() === e.getUTCFullYear()) {
            label = BG_MONTHS[s.getUTCMonth()] + ' – ' + BG_MONTHS[e.getUTCMonth()] + ' ' + e.getUTCFullYear();
        } else {
            label = BG_MONTHS[s.getUTCMonth()] + ' ' + s.getUTCFullYear() + ' – ' + BG_MONTHS[e.getUTCMonth()] + ' ' + e.getUTCFullYear();
        }

    } else if (bg_period_type === 'day') {
        label = s.getUTCDate() + ' ' + BG_MONTHS[s.getUTCMonth()] + ' ' + s.getUTCFullYear();

    } else {
        var fmt = function(d) { return d.getUTCDate() + ' ' + BG_MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
        label = (s.getUTCDate() === e.getUTCDate() && s.getUTCMonth() === e.getUTCMonth())
            ? fmt(s) : fmt(s) + ' – ' + fmt(e);
    }

    var el = document.getElementById('bargraph-date-label');
    if (el) el.textContent = label;
}

function bargraph_load(start, end) {
    // Guard: if the user switched to power graph while this was pending, do nothing
    if (viewmode !== 'bargraph') return;

bargraph_start = start;
    bargraph_end = end;
    bargraph_date_label(start, end);

    document.getElementById('hp2-overlay').style.display = 'flex';
    document.getElementById('hp2-overlay-text').textContent = 'Loading daily data…';

    $.ajax({
        url: path + "app/getdailydata",
        data: { id: config.id, apikey: apikey, start: Math.floor(start / 1000), end: Math.floor(end / 1000) },
        async: true,
        dataType: "text",
        success: function(csv) {
            if (viewmode !== 'bargraph') return;  // mode changed while AJAX was in flight
            parse_daily_csv(csv);
            if (!daily_data || daily_data.length === 0) {
                document.getElementById('hp2-overlay-text').textContent = 'No data for this period';
                return;
            }
            bargraph_draw();
            document.getElementById('hp2-overlay').style.display = 'none';
        },
        error: function() {
            if (viewmode !== 'bargraph') return;
            document.getElementById('hp2-overlay-text').textContent = 'Failed to load data';
        }
    });
}

function parse_daily_csv(csv) {
    daily_data = [];
    daily_fields = [];
    var lines = csv.trim().split('\n');
    if (lines.length < 2) return;
    daily_fields = lines[0].split(',');
    for (var i = 1; i < lines.length; i++) {
        var vals = lines[i].split(',');
        if (vals.length < daily_fields.length) continue;
        var row = {};
        for (var j = 0; j < daily_fields.length; j++) {
            row[daily_fields[j]] = parseFloat(vals[j]);
        }
        daily_data.push(row);
    }
}

function bargraph_aggregate(rows, agg) {
    if (agg === 'day') return rows.map(function(r) { return [r]; });

    var groups = {};
    rows.forEach(function(r) {
        var ts = r.timestamp * 1000;
        var d = server_date(ts);
        var y = d.getUTCFullYear(), m = d.getUTCMonth(), dom = d.getUTCDate();
        var key;
        if (agg === 'week') {
            var day = d.getUTCDay();
            var diff = (day === 0) ? -6 : 1 - day;
            key = server_midnight_ms(y, m, dom + diff);
        } else if (agg === 'month') {
            key = server_midnight_ms(y, m, 1);
        } else { // year
            key = server_midnight_ms(y, 0, 1);
        }
        if (!groups[key]) groups[key] = [];
        groups[key].push(r);
    });
    return Object.keys(groups).sort(function(a,b){return a-b;}).map(function(k) { return groups[k]; });
}

function bargraph_sum(group, field) {
    var total = 0;
    group.forEach(function(r) {
        var v = r[field];
        if (v && !isNaN(v)) total += v;
    });
    return total;
}

function bargraph_cop(group, mode) {
    var elec = bargraph_sum(group, BG_MODE_ELEC[mode] || BG_MODE_ELEC.combined);
    var heat = bargraph_sum(group, BG_MODE_HEAT[mode] || BG_MODE_HEAT.combined);
    return (elec > 0) ? heat / elec : null;
}

function bargraph_label(groupTs, agg) {
    var d = server_date(groupTs);
    if (agg === 'year')  return d.getUTCFullYear().toString();
    if (agg === 'month') return BG_MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
    if (agg === 'week') {
        var end = server_date(groupTs + 6 * DAY);
        if (d.getUTCMonth() === end.getUTCMonth()) {
            return d.getUTCDate() + '–' + end.getUTCDate() + ' ' + BG_MONTHS[d.getUTCMonth()];
        }
        return d.getUTCDate() + ' ' + BG_MONTHS[d.getUTCMonth()] + ' – ' + end.getUTCDate() + ' ' + BG_MONTHS[end.getUTCMonth()];
    }
    return d.getUTCDate() + ' ' + BG_MONTHS[d.getUTCMonth()]; // day
}

function bargraph_draw() {
    if (!daily_data || daily_data.length === 0) {
        if (bargraph_chart) { bargraph_chart.destroy(); bargraph_chart = null; }
        return;
    }

    var mode = bargraph_mode;
    var agg  = bargraph_agg;
    var groups = bargraph_aggregate(daily_data, agg);

    var labels = [], elecData = [], heatData = [], copData = [];
    var elecField = BG_MODE_ELEC[mode] || BG_MODE_ELEC.combined;
    var heatField = BG_MODE_HEAT[mode] || BG_MODE_HEAT.combined;

    groups.forEach(function(group) {
        var ts = group[0].timestamp * 1000;
        labels.push(bargraph_label(ts, agg));
        elecData.push(parseFloat(bargraph_sum(group, elecField).toFixed(2)));
        heatData.push(parseFloat(bargraph_sum(group, heatField).toFixed(2)));
        var cop = bargraph_cop(group, mode);
        copData.push(cop !== null ? parseFloat(cop.toFixed(2)) : null);
    });

    var ctx = document.getElementById('hp2-chart');
    if (!ctx) return;

    // Outside temp data — daily average from daily_data rows
    var outsideTempField = 'combined_outsideT_mean';
    var outsideData = groups.map(function(group) {
        var vals = group.map(function(r) { return r[outsideTempField]; }).filter(function(v) { return v !== undefined && !isNaN(v); });
        return vals.length ? vals.reduce(function(a,b){return a+b;}) / vals.length : null;
    });
    var hasOutsideTemp = outsideData.some(function(v) { return v !== null; });

    var datasets = [
        {
            label: 'Electricity (kWh)',
            data: elecData,
            backgroundColor: 'rgba(74,158,255,0.75)',
            borderColor: '#4a9eff',
            borderWidth: 1,
            yAxisID: 'y',
            order: 2,
            hidden: !!bg_series_hidden[0],
        },
        {
            label: 'Heat Output (kWh)',
            data: heatData,
            backgroundColor: 'rgba(255,107,53,0.75)',
            borderColor: '#ff6b35',
            borderWidth: 1,
            yAxisID: 'y',
            order: 3,
            hidden: !!bg_series_hidden[1],
        },
        {
            type: 'line',
            label: 'COP',
            data: copData,
            borderColor: '#52c785',
            backgroundColor: 'transparent',
            borderWidth: 2,
            pointRadius: 4,
            pointBackgroundColor: '#52c785',
            yAxisID: 'y1',
            spanGaps: false,
            order: 1,
            hidden: !!bg_series_hidden[2],
        },
        // Outside temp line (index 3) — only if data available
        {
            type: 'line',
            label: 'Outside Temp',
            data: hasOutsideTemp ? outsideData : [],
            borderColor: '#818cf8',
            backgroundColor: 'transparent',
            borderWidth: 1.5,
            pointRadius: 3,
            pointBackgroundColor: '#818cf8',
            yAxisID: 'y2',
            spanGaps: true,
            order: 0,
            hidden: !!bg_series_hidden[3] || !hasOutsideTemp,
        }
    ];

    var options = {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        onHover: function(event) {
            if (event.native) bg_mouse_y = event.native.offsetY;
        },
        plugins: {
            legend: { display: false },
            zoom: { zoom: { drag: { enabled: false }, pinch: { enabled: false }, wheel: { enabled: false } } },
            tooltip: {
                mode: 'index',
                intersect: false,
                // Filter out hidden series and null values before sorting
                filter: function(item) {
                    var ds = item.chart.data.datasets[item.datasetIndex];
                    if (!ds || ds.hidden) return false;
                    return item.raw !== null && item.raw !== undefined && !isNaN(item.element.y);
                },
                // Sort by proximity to cursor Y — bars use element.y (top of bar)
                itemSort: function(a, b) {
                    return Math.abs(a.element.y - bg_mouse_y) - Math.abs(b.element.y - bg_mouse_y);
                },
                callbacks: {
                    title: function(items) {
                        return items.length ? items[0].label : '';
                    },
                    // beforeBody runs once after filter+sort, before label/labelTextColor
                    beforeBody: function(items) {
                        bg_nearest_idx = items.length ? items[0].datasetIndex : -1;
                    },
                    label: function(ctx) {
                        var val = ctx.raw;
                        if (val === null || val === undefined) return null;
                        var nearest = ctx.datasetIndex === bg_nearest_idx;
                        var formatted = ctx.dataset.label === 'COP'
                            ? 'COP: ' + val.toFixed(2)
                            : ctx.dataset.label + ': ' + val.toFixed(1) + ' kWh';
                        return (nearest ? '▶ ' : '    ') + formatted;
                    },
                    labelTextColor: function(ctx) {
                        return ctx.datasetIndex === bg_nearest_idx ? '#ffffff' : 'rgba(255,255,255,0.65)';
                    },
                    labelColor: function(ctx) {
                        var c = ctx.dataset.borderColor || '#888';
                        return { borderColor: c, backgroundColor: c };
                    }
                }
            },
        },
        scales: {
            x: {
                ticks: { color: 'var(--hp2-text-muted)', maxRotation: 45, autoSkip: false },
                grid: { color: 'rgba(128,128,128,0.1)' }
            },
            // kWh axis: adaptive — solo series gets coloured border + no label
            // (same rule as power graph: shared=grey+label, solo=colour+no label)
            y: (function() {
                var elecOn = !bg_series_hidden[0];
                var heatOn = !bg_series_hidden[1];
                var solo = (elecOn && !heatOn) ? '#4a9eff'
                         : (!elecOn && heatOn) ? '#ff6b35'
                         : null;
                return {
                    type: 'linear', position: 'left',
                    title: { display: !solo, text: 'kWh', color: '#9ca3af', font: { size: 10 } },
                    ticks: { color: '#9ca3af' },
                    grid: { color: 'rgba(128,128,128,0.08)' },
                    border: { color: solo || '#9ca3af', width: solo ? 2 : 1 },
                    min: 0
                };
            })(),
            y1: {
                type: 'linear', position: 'right',
                display: !bg_series_hidden[2],
                title: { display: false },
                ticks: { color: '#9ca3af' },
                grid: { drawOnChartArea: false },
                border: { color: '#52c785', width: 2 },
                min: 0
            },
            y2: {
                type: 'linear', position: 'right',
                display: hasOutsideTemp && !bg_series_hidden[3],
                title: { display: false },
                ticks: { color: '#9ca3af' },
                grid: { drawOnChartArea: false },
                border: { color: '#818cf8', width: 2 }
            }
        },
        onClick: function(evt, elements) {
            if (elements.length === 0 || viewmode !== 'bargraph') return;
            var idx = elements[0].index;
            var group = groups[idx];
            if (!group || !group[0]) return;
            var group_ts = group[0].timestamp * 1000;

            // setTimeout(0) defers execution to avoid destroying the Chart.js chart
            // from inside its own onClick handler, which causes a Chart.js error.
            setTimeout(function() {
                if (bargraph_agg === 'year') {
                    // All/multi-year view → drill into that calendar year, By Month
                    var d = new Date(group_ts);
                    var yStart = new Date(d.getFullYear(), 0, 1).getTime();
                    var yEnd   = new Date(d.getFullYear(), 11, 31, 23, 59, 59, 999).getTime();
                    bg_period_type = 'year';
                    bargraph_agg   = 'month';
                    bargraph_start = yStart;
                    bargraph_end   = yEnd;
                    setPillActive(document.getElementById('bargraph-period-btns'), 'period', '365');
                    bargraph_load(yStart, yEnd);

                } else if (bargraph_agg === 'month') {
                    // Year view (By Month) → drill into that calendar month, By Day
                    var d = new Date(group_ts);
                    var mStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
                    var mEnd   = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
                    bg_period_type = 'month';
                    bargraph_agg   = 'day';
                    bargraph_start = mStart;
                    bargraph_end   = mEnd;
                    setPillActive(document.getElementById('bargraph-period-btns'), 'period', '30');
                    bargraph_load(mStart, mEnd);

                } else if (bargraph_agg === 'week') {
                    // 3M view (By Week) → drill into that week's daily view
                    var d = new Date(group_ts);
                    var dow = d.getDay() === 0 ? 6 : d.getDay() - 1;
                    d.setDate(d.getDate() - dow); d.setHours(0,0,0,0);
                    var wStart = d.getTime();
                    var wEnd   = wStart + 7 * DAY;
                    bg_period_type = 'week';
                    bargraph_agg   = 'day';
                    bargraph_start = wStart;
                    bargraph_end   = wEnd;
                    setPillActive(document.getElementById('bargraph-period-btns'), 'period', '7');
                    bargraph_load(wStart, wEnd);

                } else {
                    // By Day → drill into the power graph for that specific day
                    last_bargraph_start = bargraph_start;
                    last_bargraph_end   = bargraph_end;
                    view.start = group_ts;
                    view.end   = group_ts + DAY;
                    viewmode   = 'powergraph';
                    show_powergraph_view();
                    powergraph_sync_active_button();
                    powergraph_load();
                }
            }, 0);
        }
    };

    if (bargraph_chart) {
        bargraph_chart.data.labels = labels;
        bargraph_chart.data.datasets = datasets;
        bargraph_chart.options = options;
        bargraph_chart.update('none');
    } else {
        bargraph_chart = new Chart(ctx, {
            type: 'bar',
            data: { labels: labels, datasets: datasets },
            options: options,
            plugins: [bg_labels_plugin],
        });
    }

    // Sync legend button states and hide outside temp button if data unavailable
    document.querySelectorAll('#hp2-bg-legend [data-bg-idx]').forEach(function(btn) {
        var idx = parseInt(btn.dataset.bgIdx);
        if (idx === 3) {
            btn.style.display = hasOutsideTemp ? '' : 'none';
        }
        btn.classList.toggle('hp2-off', !!bg_series_hidden[idx]);
    });
}

function process_daily_data() {
    if (viewmode !== 'bargraph') return;
    document.getElementById('hp2-overlay').style.display = 'flex';
    document.getElementById('hp2-overlay-text').textContent = 'Processing daily data…';

    var run_processing = function(callback) {
        if (viewmode !== 'bargraph') {
            document.getElementById('hp2-overlay').style.display = 'none';
            return;
        }
        $.ajax({
            url: path + "app/processdaily",
            data: { id: config.id, apikey: apikey, timeout: 3 },
            async: true,
            dataType: "json",
            success: function(result) {
                if (viewmode !== 'bargraph') { document.getElementById('hp2-overlay').style.display = 'none'; return; }
                if (result && result.days_left > 0) {
                    document.getElementById('hp2-overlay-text').textContent = 'Processing: ' + result.days_processed + ' days done, ' + result.days_left + ' remaining…';
                    setTimeout(function() { run_processing(callback); }, 100);
                } else {
                    document.getElementById('hp2-overlay').style.display = 'none';
                    if (callback) callback();
                }
            },
            error: function() {
                document.getElementById('hp2-overlay').style.display = 'none';
            }
        });
    };
    run_processing(function() {
        bargraph_load(bargraph_start, bargraph_end);
    });
}
