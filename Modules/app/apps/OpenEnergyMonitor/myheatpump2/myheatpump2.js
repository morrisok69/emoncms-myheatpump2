// myheatpump2 — main entry point
// Replaces myheatpump.js; uses Chart.js instead of Flot.

// -----------------------------------------------------------------------
// Server-timezone helpers
// -----------------------------------------------------------------------
// The server (PHP) stores daily stats at local midnight in its own timezone
// (e.g. BST = UTC+1, or UTC+5:30 etc).  We derive the offset from end_time
// (a PHP-provided Unix timestamp) so all date arithmetic uses the server's
// calendar day boundaries, regardless of the browser's local timezone.
//
// SERVER_MIDNIGHT_SHIFT_MS: how many ms to subtract from UTC midnight to
// reach the server's midnight.  e.g. BST (UTC+1) → 3600000.
// Set by PHP in the inline <script> block before this file loads.
// Fallback to 0 (UTC) only if PHP didn't set it.
if (typeof SERVER_MIDNIGHT_SHIFT_MS === 'undefined') var SERVER_MIDNIGHT_SHIFT_MS = 0;

// Returns the ms timestamp for midnight on (year, month, day) in the server's tz.
// JavaScript Date.UTC arithmetic handles month/day overflow correctly.
function server_midnight_ms(year, month, day) {
    return Date.UTC(year, month, day) - SERVER_MIDNIGHT_SHIFT_MS;
}

// Returns a Date whose getUTC* methods give the correct server-timezone date.
function server_date(ts_ms) {
    return new Date(ts_ms + SERVER_MIDNIGHT_SHIFT_MS);
}

feed.apikey = apikey;
feed.public_userid = public_userid;
feed.public_username = public_username;

// -----------------------------------------------------------------------
// Feed configuration (identical to myheatpump)
// -----------------------------------------------------------------------
config.app = {
    "app_name":            { type:"value",    name:"App title",          default:"MY HEATPUMP",    optional:true },
    "heatpump_elec":       { type:"feed",     autoname:"heatpump_elec",                             description:"Electric use in watts" },
    "heatpump_elec_kwh":   { type:"feed",     autoname:"heatpump_elec_kwh",                         description:"Cumulative electric use kWh" },
    "heatpump_heat":       { type:"feed",     autoname:"heatpump_heat",  optional:true,             description:"Heat output in watts" },
    "heatpump_heat_kwh":   { type:"feed",     autoname:"heatpump_heat_kwh", optional:true,          description:"Cumulative heat output kWh" },
    "heatpump_flowT":      { type:"feed",     autoname:"heatpump_flowT", optional:true,             description:"Flow temperature" },
    "heatpump_returnT":    { type:"feed",     autoname:"heatpump_returnT", optional:true,           description:"Return temperature" },
    "heatpump_outsideT":   { type:"feed",     autoname:"heatpump_outsideT", optional:true,          description:"Outside temperature" },
    "heatpump_roomT":      { type:"feed",     autoname:"heatpump_roomT", optional:true,             description:"Room temperature" },
    "heatpump_targetT":    { type:"feed",     autoname:"heatpump_targetT", optional:true,           description:"Target temperature" },
    "heatpump_flowrate":   { type:"feed",     autoname:"heatpump_flowrate", optional:true,          description:"Flow rate" },
    "heatpump_dhw":        { type:"feed",     autoname:"heatpump_dhw",   optional:true,             description:"DHW circuit status" },
    "heatpump_ch":         { type:"feed",     autoname:"heatpump_ch",    optional:true,             description:"Central heating circuit status" },
    "heatpump_cooling":    { type:"feed",     autoname:"heatpump_cooling", optional:true,           description:"Cooling status" },
    "heatpump_error":      { type:"feed",     autoname:"heatpump_error", optional:true,             description:"Heat meter error state" },
    "immersion_elec":      { type:"feed",     autoname:"immersion_elec", optional:true,             description:"Immersion electric watts" },
    "heatpump_dhwT":       { type:"feed",     autoname:"heatpump_dhwT",  optional:true,             description:"DHW temperature" },
    "heatpump_dhwTargetT": { type:"feed",     autoname:"heatpump_dhwTargetT", optional:true,        description:"Target DHW temperature" },
    "heatpump_dhwT_unit":  { type:"select",   name:"DHW unit",  options:{"%":"%","°C":"°C"}, default:"°C", optional:true },
    "boiler_heat":         { type:"feed",     autoname:"boiler_heat",    optional:true,             description:"Boiler heat output watts" },
    "starting_power":      { type:"value",    default:150,  name:"Starting power",                  description:"Standby threshold in watts" },
    "heatpumpmonitor_id":  { type:"value",    default:0,    name:"HeatpumpMonitor.org system ID", optional:true, description:"Your numeric system ID from heatpumpmonitor.org (e.g. 295 from the URL /system/view?id=295). Leave blank if you don't have a profile." },
    "auto_detect_cooling": { type:"checkbox", default:false, name:"Auto detect cooling" },
    "enable_process_daily":{ type:"checkbox", default:true,  name:"Enable daily pre-processor" },
    "start_date":          { type:"value",    default:0,     name:"Start date",                     description:"Start date unix timestamp" },
};
config.feeds = feed.list();
config.initapp = function() { init(); };
config.showapp = function() { show(); };
config.hideapp = function() { clear(); };

// -----------------------------------------------------------------------
// State
// -----------------------------------------------------------------------
var meta = {};
var data = {};
var feeds = {};
var stats = {};
var cop_stats = {};
var viewmode = 'bargraph';
var bg_period_type = 'window';  // 'day'|'week'|'month'|'3m'|'year'|'window'
var updaterinst = false;
var progtime = 0;
var firstrun = true;

var elec_enabled = false;
var heat_enabled = false;
var immersion_enabled = false;
var boiler_enabled = false;
var show_cooling = false;
var show_flow_rate = false;
var show_dhw_temp = false;
var show_instant_cop = false;

var start_time = 0;
var end_time = 0;
var heatpump_elec_start = 0;
var heatpump_heat_start = 0;

var realtime_cop_mode = '30min';

var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const MINUTE = 60 * 1000;
const HOUR   = 60 * MINUTE;
const DAY    = 24 * HOUR;

var view = { start: 0, end: 0, interval: 60000 };

config.init();

// -----------------------------------------------------------------------
// Initialise (called by config system after feeds resolved)
// -----------------------------------------------------------------------
function init() {
    feeds = {};
    for (var key in config.app) {
        if (config.app[key].value) feeds[key] = config.feedsbyid[config.app[key].value];
    }
}

// -----------------------------------------------------------------------
// Show (called when app becomes visible)
// -----------------------------------------------------------------------
function show() {
    var appEl = document.getElementById('hp2-app');
    if (appEl) appEl.style.display = '';
    // Expand the emoncms content container beyond its 1150px default
    var container = document.querySelector('.content-container');
    if (container) container.classList.add('hp2-expanded');

    document.getElementById('app_name').textContent = config.app['app_name'].value || 'MY HEATPUMP';

    elec_enabled      = !!(feeds["heatpump_elec_kwh"]);
    heat_enabled      = !!(feeds["heatpump_heat"] && feeds["heatpump_heat_kwh"]);
    immersion_enabled = !!(feeds["immersion_elec"]);
    boiler_enabled    = !!(feeds["boiler_heat"]);

    if (elec_enabled) {
        meta["heatpump_elec_kwh"] = feed.getmeta(feeds["heatpump_elec_kwh"].id);
        if (feeds["heatpump_elec"]) meta["heatpump_elec"] = feed.getmeta(feeds["heatpump_elec"].id);
        if (meta["heatpump_elec_kwh"].start_time > start_time) start_time = meta["heatpump_elec_kwh"].start_time;
        if (meta["heatpump_elec_kwh"].end_time   > end_time)   end_time   = meta["heatpump_elec_kwh"].end_time;
    }
    if (heat_enabled) {
        meta["heatpump_heat_kwh"] = feed.getmeta(feeds["heatpump_heat_kwh"].id);
        meta["heatpump_heat"]     = feed.getmeta(feeds["heatpump_heat"].id);
        if (meta["heatpump_heat_kwh"].start_time > start_time) start_time = meta["heatpump_heat_kwh"].start_time;
        if (meta["heatpump_heat_kwh"].end_time   > end_time)   end_time   = meta["heatpump_heat_kwh"].end_time;
    }

    var alltime_start = start_time;
    var config_start = config.app.start_date ? config.app.start_date.value * 1 : 0;
    if (config_start > alltime_start) alltime_start = config_start;

    var d = new Date(alltime_start * 1000);
    var el = document.getElementById('all_time_history_title');
    if (el) el.textContent = 'Total since ' + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();

    if (elec_enabled) heatpump_elec_start = feed.getvalue(feeds["heatpump_elec_kwh"].id, alltime_start);
    if (heat_enabled) heatpump_heat_start = feed.getvalue(feeds["heatpump_heat_kwh"].id, alltime_start);

    var now = Date.now();
    var end = end_time * 1000;

    if (now - end > HOUR) {
        var lu = document.getElementById('last_updated');
        if (lu) {
            var ld = server_date(end);
            lu.textContent = 'Last updated: ' + ld.getUTCDate() + ' ' + months[ld.getUTCMonth()] + ' ' + ld.getUTCFullYear()
                + '  ' + String(ld.getUTCHours()).padStart(2,'0') + ':' + String(ld.getUTCMinutes()).padStart(2,'0');
            lu.style.display = '';
        }
    }

    // Always start in summary (bar chart) view — user drills down to detail
    var anchor = server_date(end_time * 1000);
    var bgWin  = bg_period_window('month', anchor);
    var bgStart = bgWin ? bgWin.start : end - 30 * DAY;
    var bgEnd   = bgWin ? bgWin.end   : end;
    if (bgStart < start_time * 1000) bgStart = start_time * 1000;
    bargraph_agg   = 'day';
    bg_period_type = 'month';
    viewmode = 'bargraph';
    show_bargraph_view();
    setPillActive(document.getElementById('bargraph-period-btns'), 'period', '30');
    bargraph_load(bgStart, bgEnd);
    if (config.app.enable_process_daily && config.app.enable_process_daily.value) {
        process_daily_data();
    }

    progtime = now;
    updater();
    updaterinst = setInterval(updater, 10000);

    // All-time totals
    if (config.app.enable_process_daily && config.app.enable_process_daily.value) {
        $.ajax({
            url: path + "app/gettotals",
            data: { id: config.id, apikey: apikey },
            dataType: "json",
            success: function(result) {
                if (!result) return;
                if (result.combined_elec_kwh != undefined) {
                    var elEl = document.getElementById('total_elec');
                    var htEl = document.getElementById('total_heat');
                    var cpEl = document.getElementById('total_cop');
                    if (elEl) elEl.textContent = Math.round(result.combined_elec_kwh);
                    if (htEl) htEl.textContent = Math.round(result.combined_heat_kwh);
                    if (cpEl) cpEl.textContent = result.combined_cop ? result.combined_cop.toFixed(2) : '—';
                }
                if (boiler_enabled && result.boiler_kwh != undefined) {
                    var bl = document.getElementById('total_boiler');
                    var bb = document.getElementById('boiler_total_bound');
                    if (bl) bl.textContent = Math.round(result.boiler_kwh);
                    if (bb) bb.style.display = '';
                }
            }
        });
    }

    document.querySelector('.ajax-loader').style.display = 'none';

    // HeatpumpMonitor.org community rank (optional)
    load_hpm_rank();
}

function load_hpm_rank() {
    var hpm_id = config.app.heatpumpmonitor_id && parseInt(config.app.heatpumpmonitor_id.value);
    if (!hpm_id) return;

    var bound = document.getElementById('hpm_rank_bound');
    var rankEl = document.getElementById('hpm_rank');
    var avgEl  = document.getElementById('hpm_avg');
    var link   = document.getElementById('hpm_rank_link');

    if (link) link.href = 'https://heatpumpmonitor.org/system/view?id=' + hpm_id;

    // Fetch community-wide annual stats (public, no auth)
    $.ajax({
        url: 'https://heatpumpmonitor.org/system/stats/last365',
        dataType: 'json',
        success: function(data) {
            if (!data || !data[hpm_id]) {
                // System ID not found in public data (may be private or not registered)
                if (rankEl) rankEl.textContent = 'not found';
                if (bound) bound.style.display = '';
                return;
            }

            // Sort all systems by combined_cop descending to find rank
            var systems = Object.keys(data).map(function(id) {
                return { id: parseInt(id), cop: parseFloat(data[id].combined_cop) || 0 };
            }).filter(function(s) { return !isNaN(s.cop) && s.cop > 0; });

            systems.sort(function(a, b) { return b.cop - a.cop; });

            var rank  = systems.findIndex(function(s) { return s.id === hpm_id; }) + 1;
            var total = systems.length;
            var myCop = data[hpm_id].combined_cop;
            var avg   = systems.reduce(function(s, x) { return s + x.cop; }, 0) / total;
            var pct   = rank > 0 ? Math.round((1 - rank / total) * 100) : null;

            if (rankEl) rankEl.textContent = rank > 0
                ? '#' + rank + ' of ' + total
                : 'not ranked';

            if (avgEl && avg > 0) {
                avgEl.textContent = 'You: ' + (myCop ? myCop.toFixed(2) : '—')
                    + '  |  Avg: ' + avg.toFixed(2)
                    + (pct !== null ? '  |  Top ' + (100 - pct) + '%' : '');
            }

            if (bound) bound.style.display = '';
        },
        error: function() {
            // Silently fail — heatpumpmonitor.org may be unreachable
        }
    });
}

function clear() {
    clearInterval(updaterinst);
    // Restore emoncms container width when leaving the app
    var container = document.querySelector('.content-container');
    if (container) container.classList.remove('hp2-expanded');
}

// -----------------------------------------------------------------------
// 10-second updater
// -----------------------------------------------------------------------
function updater() {
    feed.listbyidasync(function(result) {
        if (!result) return;
        for (var key in config.app) {
            if (config.app[key].value) feeds[key] = result[config.app[key].value];
        }
        var elEl = document.getElementById('heatpump_elec');
        var htEl = document.getElementById('heatpump_heat');
        var ftEl = document.getElementById('heatpump_flowT');
        var copEl = document.getElementById('realtime_cop_value');

        if (feeds["heatpump_elec"] && elEl) elEl.textContent = Math.round(feeds["heatpump_elec"].value);
        if (feeds["heatpump_heat"] && htEl) htEl.textContent = Math.round(feeds["heatpump_heat"].value);
        if (feeds["heatpump_flowT"] && ftEl) ftEl.textContent = parseFloat(feeds["heatpump_flowT"].value).toFixed(1);

        if (realtime_cop_mode === 'inst' && feeds["heatpump_elec"] && feeds["heatpump_heat"]) {
            var cop_inst = feeds["heatpump_elec"].value > 0 ? feeds["heatpump_heat"].value / feeds["heatpump_elec"].value : 0;
            if (copEl) copEl.textContent = cop_inst.toFixed(2);
        }

        // Fallback all-time from live feeds
        if (!config.app.enable_process_daily || !config.app.enable_process_daily.value) {
            var total_elec = elec_enabled ? feeds["heatpump_elec_kwh"].value - heatpump_elec_start : 0;
            var total_heat = heat_enabled ? feeds["heatpump_heat_kwh"].value - heatpump_heat_start : 0;
            var total_cop  = total_elec > 0 ? total_heat / total_elec : 0;
            var te = document.getElementById('total_elec'); if (te) te.textContent = total_elec < 20 ? total_elec.toFixed(1) : Math.round(total_elec);
            var th = document.getElementById('total_heat'); if (th) th.textContent = total_heat < 20 ? total_heat.toFixed(1) : Math.round(total_heat);
            var tc = document.getElementById('total_cop');  if (tc) tc.textContent = total_cop.toFixed(2);
        }

        var now = Date.now();
        if (progtime < (now - MINUTE) || firstrun) {
            firstrun = false;
            var elec = elec_enabled ? get_average("heatpump_elec", 1800) : 0;
            var heat = heat_enabled ? get_average("heatpump_heat", 1800) : 0;
            var COP  = (elec > 0 && heat > 0) ? heat / elec : 0;
            if (realtime_cop_mode === '30min' && copEl) copEl.textContent = COP.toFixed(2);

            // Auto-scroll power graph if live
            if (viewmode === 'powergraph') {
                var timeWindow = view.end - view.start;
                if (view.end > progtime - 5 * MINUTE && timeWindow <= 2 * DAY) {
                    if (view.end < now) { view.end = now; view.start = view.end - timeWindow; }
                    powergraph_load();
                }
            }
            progtime = now;
        }
    });
}

function get_average(name, duration) {
    if (!feeds[name]) return 0;
    var dps = feed.getdata(feeds[name].id, feeds[name].time - duration, feeds[name].time, 60, 1, 0, 0, 0);
    var sum = 0, n = 0;
    for (var z in dps) { sum += dps[z][1]; n++; }
    return n > 0 ? sum / n : 0;
}

// -----------------------------------------------------------------------
// View switching helpers
// -----------------------------------------------------------------------
function show_bargraph_view() {
    document.getElementById('bargraph-controls').style.display = '';
    document.getElementById('powergraph-controls').style.display = 'none';
    document.getElementById('window-cop-bar').style.display = 'none';
    document.getElementById('hp2-bg-legend').style.display = '';
    document.getElementById('hp2-series-toggles').style.display = 'none';
    var ss = document.getElementById('hp2-stats-section');
    if (ss) ss.style.display = 'none';
    viewmode = 'bargraph';
    if (powergraph_chart) { powergraph_chart.destroy(); powergraph_chart = null; }
}

function show_powergraph_view() {
    document.getElementById('bargraph-controls').style.display = 'none';
    document.getElementById('powergraph-controls').style.display = '';
    document.getElementById('window-cop-bar').style.display = '';
    document.getElementById('hp2-bg-legend').style.display = 'none';
    document.getElementById('hp2-series-toggles').style.display = '';
    viewmode = 'powergraph';
    if (bargraph_chart) { bargraph_chart.destroy(); bargraph_chart = null; }
}


function setPillActive(container, selector, value) {
    container.querySelectorAll('.hp2-pill').forEach(function(p) {
        p.classList.toggle('active', p.dataset[selector] === value || p.dataset[selector] == value);
    });
}

// -----------------------------------------------------------------------
// Events
// -----------------------------------------------------------------------

// Tabs removed — navigation is now via drill-down and Live button

// Bargraph mode buttons
document.querySelectorAll('#bargraph-mode-btns .hp2-pill').forEach(function(btn) {
    btn.addEventListener('click', function() {
        bargraph_mode = this.dataset.mode;
        setPillActive(document.getElementById('bargraph-mode-btns'), 'mode', bargraph_mode);
        bargraph_draw();
    });
});

// Build start/end for a given period type anchored to a reference date
function bg_period_window(type, anchor_date) {
    // anchor_date must be a server_date() result — use getUTC* methods
    var y = anchor_date.getUTCFullYear();
    var m = anchor_date.getUTCMonth();
    var dom = anchor_date.getUTCDate();
    var s, e;
    if (type === 'day') {
        s = server_midnight_ms(y, m, dom);
        e = s + DAY;
    } else if (type === 'week') {
        var dow = anchor_date.getUTCDay() === 0 ? 6 : anchor_date.getUTCDay() - 1;
        s = server_midnight_ms(y, m, dom - dow);
        e = s + 7 * DAY;
    } else if (type === 'month') {
        s = server_midnight_ms(y, m, 1);
        e = server_midnight_ms(y, m + 1, 1) - 1; // 1ms before next-month midnight
    } else if (type === '3m') {
        e = server_midnight_ms(y, m + 1, 1) - 1;
        s = server_midnight_ms(y, m - 2, 1);
    } else if (type === 'year') {
        s = server_midnight_ms(y, 0, 1);
        e = server_midnight_ms(y + 1, 0, 1) - 1;
    } else {
        return null;
    }
    return { start: Math.max(s, start_time * 1000), end: e };
}

// Navigate to the previous calendar period
function bg_prev_period() {
    var d = server_date(bargraph_start);
    if (bg_period_type === 'day') {
        d.setUTCDate(d.getUTCDate() - 1);
    } else if (bg_period_type === 'week') {
        d.setUTCDate(d.getUTCDate() - 7);
    } else if (bg_period_type === 'month') {
        d.setUTCMonth(d.getUTCMonth() - 1);
    } else if (bg_period_type === '3m') {
        d.setUTCMonth(d.getUTCMonth() - 3);
    } else if (bg_period_type === 'year') {
        d.setUTCFullYear(d.getUTCFullYear() - 1);
    } else {
        return null;
    }
    return bg_period_window(bg_period_type, d);
}

// Navigate to the next calendar period
function bg_next_period() {
    var d = server_date(bargraph_start);
    if (bg_period_type === 'day') {
        d.setUTCDate(d.getUTCDate() + 1);
    } else if (bg_period_type === 'week') {
        d.setUTCDate(d.getUTCDate() + 7);
    } else if (bg_period_type === 'month') {
        d.setUTCMonth(d.getUTCMonth() + 1);
    } else if (bg_period_type === '3m') {
        d.setUTCMonth(d.getUTCMonth() + 3);
    } else if (bg_period_type === 'year') {
        d.setUTCFullYear(d.getUTCFullYear() + 1);
    } else {
        return null;
    }
    return bg_period_window(bg_period_type, d);
}

// Bargraph period buttons — calendar-aligned windows
document.querySelectorAll('#bargraph-period-btns .hp2-pill').forEach(function(btn) {
    btn.addEventListener('click', function() {
        var period = this.dataset.period;
        setPillActive(document.getElementById('bargraph-period-btns'), 'period', period);
        var anchor = server_date(end_time * 1000);
        var bgStart, bgEnd = end_time * 1000;

        var typeMap = { 'day':'day', '7':'week', '30':'month', '90':'3m', '365':'year' };
        bg_period_type = typeMap[period] || 'window';

        // Auto-set aggregation — period determines the granularity
        var autoAgg = { '7':'day', '30':'day', '90':'week', '365':'month' };
        if (autoAgg[period]) {
            bargraph_agg = autoAgg[period];
        } else if (period === 'alltime') {
            // Auto-detect: use yearly bars if data spans more than ~18 months
            var span_years = ((end_time - start_time) * 1000) / (365 * DAY);
            bargraph_agg = span_years >= 1.5 ? 'year' : 'month';
        }

        if (period === 'alltime') {
            bg_period_type = 'window';
            bgStart = start_time * 1000;
        } else {
            var win = bg_period_window(bg_period_type, anchor);
            if (win) { bgStart = win.start; bgEnd = win.end; }
            else bgStart = bgEnd - parseInt(period) * DAY;
        }

        if (bgStart < start_time * 1000) bgStart = start_time * 1000;
        bargraph_load(bgStart, bgEnd);
    });
});

// Aggregation buttons removed — period buttons now set aggregation automatically

// Powergraph back button
document.getElementById('pg-back').addEventListener('click', function() {
    show_bargraph_view();
    var bgEnd   = last_bargraph_end   || end_time * 1000;
    var bgStart = last_bargraph_start || (bgEnd - 30 * DAY);
    bargraph_load(bgStart, bgEnd);
});

// Powergraph navigation
function pg_nav_load() { powergraph_sync_active_button(); powergraph_load(); }

document.getElementById('pg-left').addEventListener('click', function() {
    var w = view.end - view.start;
    // If viewing a whole day, step back exactly one day (midnight to midnight)
    if (Math.abs(w - DAY) < 60000) {
        var sd = server_date(view.start);
        view.start = server_midnight_ms(sd.getUTCFullYear(), sd.getUTCMonth(), sd.getUTCDate() - 1);
        view.end = view.start + DAY;
    } else {
        view.end -= w; view.start -= w;
    }
    pg_nav_load();
});
document.getElementById('pg-right').addEventListener('click', function() {
    var w = view.end - view.start;
    if (Math.abs(w - DAY) < 60000) {
        var sd = server_date(view.start);
        view.start = server_midnight_ms(sd.getUTCFullYear(), sd.getUTCMonth(), sd.getUTCDate() + 1);
        view.end = view.start + DAY;
    } else {
        view.end += w; view.start += w;
    }
    pg_nav_load();
});
// Reset drag-zoom — restores the view to before the drag was applied
document.getElementById('pg-reset-zoom').addEventListener('click', function() {
    if (powergraph_chart && pg_zoom_origin) {
        powergraph_chart.resetZoom();
        view.start = pg_zoom_origin.start;
        view.end   = pg_zoom_origin.end;
        pg_zoom_origin = null;
        this.style.display = 'none';
        powergraph_update_date_label();
        powergraph_sync_active_button();
    }
});
// pg-zoomout removed — replaced by ↩ Reset for drag-zoom and navigation buttons for manual zoom

// Powergraph time window buttons
document.querySelectorAll('[data-pgtime], [data-pgday]').forEach(function(btn) {
    btn.addEventListener('click', function() {
        document.querySelectorAll('[data-pgtime],[data-pgday]').forEach(function(b) { b.classList.remove('active'); });
        this.classList.add('active');

        if (this.dataset.pgday !== undefined) {
            // "Today" — always jumps to today's midnight-to-midnight (absolute)
            var daysBack = parseInt(this.dataset.pgday) || 0;
            var d = new Date();
            d.setHours(0, 0, 0, 0);
            d.setDate(d.getDate() - daysBack);
            view.start = d.getTime();
            view.end   = view.start + DAY;
        } else {
            // Window buttons anchor to the CURRENT view.end — so 6h/1h zoom the
            // period you're already looking at, not jump back to today.
            var hours = parseInt(this.dataset.pgtime);
            // Keep view.end, just shrink/expand start
            view.start = view.end - hours * HOUR;
        }
        powergraph_load();
    });
});

// Permalink
document.getElementById('permalink').addEventListener('click', function(e) {
    e.preventDefault();
    var url = new URL(window.location.href);
    url.searchParams.set('mode', viewmode);
    if (viewmode === 'powergraph') {
        url.searchParams.set('start', Math.round(view.start * 0.001));
        url.searchParams.set('end',   Math.round(view.end   * 0.001));
    }
    this.href = url.toString();
    if (navigator.clipboard) navigator.clipboard.writeText(url.toString());
});

// COP card click — toggle 30min / instantaneous
document.getElementById('live_cop_card').addEventListener('click', function() {
    realtime_cop_mode = (realtime_cop_mode === '30min') ? 'inst' : '30min';
    var label = document.getElementById('cop_label');
    if (label) label.textContent = realtime_cop_mode === '30min' ? 'COP 30 min' : 'COP instant';
});

// Advanced options section toggle
var advHeader = document.getElementById('hp2-adv-header');
if (advHeader) {
    advHeader.addEventListener('click', function() {
        var body = document.getElementById('hp2-adv-body');
        if (!body) return;
        var open = body.style.display !== 'none';
        body.style.display = open ? 'none' : '';
        this.textContent = (open ? '▶' : '▼') + ' Advanced options';
    });
}

// Helper: wire a checkbox to pg_opt and redraw (no data reload needed)
function pg_wire_checkbox(id, opt_key, on_enable_fn) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', function() {
        pg_opt[opt_key] = this.checked;
        if (on_enable_fn) on_enable_fn(this.checked);
        powergraph_draw();
        powergraph_update_summary();
    });
}

// Helper: wire an input to recompute optional data and redraw
function pg_wire_input(id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('change', function() { pg_recompute_draw(); });
}

// Standby threshold — affects process_stats() and calculate_window_cops() directly
pg_wire_input('starting_power');

// Instantaneous COP
pg_wire_checkbox('show_inst_cop', 'inst_cop', function(on) {
    var opts = document.getElementById('inst_cop_options');
    if (opts) opts.style.display = on ? '' : 'none';
});
pg_wire_input('inst_cop_min');
pg_wire_input('inst_cop_max');

// Defrosts
pg_wire_checkbox('show_defrosts', 'defrosts');

// Carnot simulator
pg_wire_checkbox('show_carnot', 'carnot', function(on) {
    var opts = document.getElementById('carnot_options');
    if (opts) opts.style.display = on ? '' : 'none';
    var prc = document.getElementById('show_prc_carnot');
    if (prc) { prc.disabled = !on; if (!on) { prc.checked = false; pg_opt.prc_carnot = false; } }
});
['carnot_condensing','carnot_evaporator','carnot_factor'].forEach(pg_wire_input);

// % of Carnot
pg_wire_checkbox('show_prc_carnot', 'prc_carnot');

// Detail mode selector (Full window / When running / Space heating / Water heating)
document.querySelectorAll('.hp2-cop-mode').forEach(function(btn) {
    btn.addEventListener('click', function() {
        document.querySelectorAll('.hp2-cop-mode').forEach(function(b) { b.classList.remove('active'); });
        this.classList.add('active');
        pg_stats_mode = this.dataset.mode;
        powergraph_render_stats_table(pg_stats_mode);
    });
});

// Stats table toggle
var statsToggleEl = document.getElementById('hp2-stats-toggle');
if (statsToggleEl) {
    statsToggleEl.addEventListener('click', function() {
        var body = document.getElementById('hp2-stats-body');
        if (!body) return;
        var open = body.style.display !== 'none';
        body.style.display = open ? 'none' : '';
        this.textContent = open ? '▶ Show detail' : '▼ Hide detail';
    });
}

// Bargraph legend toggle buttons — always full redraw so adaptive axis styles update
document.querySelectorAll('#hp2-bg-legend [data-bg-idx]').forEach(function(btn) {
    btn.addEventListener('click', function() {
        var idx = parseInt(this.dataset.bgIdx);
        bg_series_hidden[idx] = !bg_series_hidden[idx];
        this.classList.toggle('hp2-off', !!bg_series_hidden[idx]);
        bargraph_draw();
    });
});

// Shared live-jump logic — used by both bar chart and power graph Live buttons
function go_live() {
    view.end   = end_time * 1000;
    view.start = view.end - 6 * HOUR;
    if (viewmode !== 'powergraph') {
        last_bargraph_start = bargraph_start;
        last_bargraph_end   = bargraph_end;
        show_powergraph_view();
        if (powergraph_chart) { powergraph_chart.destroy(); powergraph_chart = null; }
    }
    powergraph_sync_active_button();
    powergraph_load();
}
document.getElementById('bg-live-btn').addEventListener('click', go_live);
document.getElementById('pg-live-btn').addEventListener('click', go_live);

// Value labels toggle — works on whichever chart is currently active
function toggle_labels() {
    bg_show_labels = !bg_show_labels;
    ['bg-labels-btn','pg-labels-btn'].forEach(function(id) {
        var el = document.getElementById(id);
        if (el) el.classList.toggle('active', bg_show_labels);
    });
    if (viewmode === 'bargraph' && bargraph_chart) bargraph_chart.update('none');
    if (viewmode === 'powergraph' && powergraph_chart) powergraph_chart.update('none');
}
document.getElementById('bg-labels-btn').addEventListener('click', toggle_labels);

// Bargraph prev/next navigation
document.getElementById('bg-prev').addEventListener('click', function() {
    var win = bg_prev_period();
    if (win) {
        bargraph_start = win.start; bargraph_end = win.end;
    } else {
        // Arithmetic fallback for non-calendar periods
        var sz = bargraph_end - bargraph_start;
        bargraph_end = bargraph_start; bargraph_start = bargraph_end - sz;
        if (bargraph_start < start_time * 1000) bargraph_start = start_time * 1000;
    }
    bargraph_load(bargraph_start, bargraph_end);
});
document.getElementById('bg-next').addEventListener('click', function() {
    var win = bg_next_period();
    if (win && win.start < end_time * 1000) {
        bargraph_start = win.start;
        bargraph_end = Math.min(win.end, end_time * 1000);
    } else if (!win) {
        // Arithmetic fallback
        var sz = bargraph_end - bargraph_start;
        bargraph_start = bargraph_end; bargraph_end = bargraph_start + sz;
        var data_end = end_time * 1000;
        if (bargraph_end > data_end) { bargraph_end = data_end; bargraph_start = bargraph_end - sz; }
    }
    bargraph_load(bargraph_start, bargraph_end);
});

// Clear daily data
var clearBtn = document.getElementById('clear-daily-data');
if (clearBtn) {
    clearBtn.addEventListener('click', function() {
        $.ajax({
            url: path + "app/cleardaily",
            data: { id: config.id, apikey: apikey },
            dataType: "json",
            success: function(result) {
                if (result && result.success) {
                    alert('Daily data cleared. Refreshing…');
                    window.location.reload();
                }
            }
        });
    });
}

