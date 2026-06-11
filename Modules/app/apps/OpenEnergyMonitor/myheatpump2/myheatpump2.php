<?php
defined('EMONCMS_EXEC') or die('Restricted access');
global $path, $session, $v;
?>
<link href="<?php echo $path; ?>Modules/app/Views/css/config.css?v=<?php echo $v; ?>" rel="stylesheet">
<link href="<?php echo $path; ?>Modules/app/Views/css/light.css?v=<?php echo $v; ?>" rel="stylesheet">
<link href="<?php echo $path; ?>Modules/app/apps/OpenEnergyMonitor/myheatpump2/style.css?v=1" rel="stylesheet">

<script type="text/javascript" src="<?php echo $path; ?>Modules/app/Lib/appconf.js?v=<?php echo $v; ?>"></script>
<script type="text/javascript" src="<?php echo $path; ?>Modules/feed/feed.js?v=102"></script>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/chartjs-adapter-date-fns@3.0.0/dist/chartjs-adapter-date-fns.bundle.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/hammerjs@2.0.8/hammer.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/chartjs-plugin-zoom@2.2.0/dist/chartjs-plugin-zoom.min.js"></script>
<!-- clipboard.js replaced by navigator.clipboard.writeText() — no external dependency needed -->

<div id="hp2-app" style="display:none">

  <!-- HEADER -->
  <div class="hp2-header">
    <div class="hp2-header-title" id="app_name">MY HEATPUMP</div>
    <div class="hp2-header-actions">
      <a id="permalink" href="" title="Share this view" class="hp2-icon-btn">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8M16 6l-4-4-4 4M12 2v13"/></svg>
      </a>
      <?php if ($session['write']): ?>
      <button class="hp2-icon-btn config-open" title="Configure app">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>
      </button>
      <?php endif; ?>
    </div>
  </div>

  <div id="last_updated" class="hp2-last-updated" style="display:none"></div>

  <!-- MAIN GRID -->
  <div class="hp2-grid">

    <!-- LEFT: LIVE PANEL -->
    <div class="hp2-live-panel">
      <div class="hp2-live-header">
        <span class="hp2-live-pulse"></span>
        <span>Live</span>
      </div>
      <div class="hp2-metric-card" id="live_cop_card" style="cursor:pointer" title="Click to toggle 30-min / instantaneous COP">
        <div class="hp2-metric-label" id="cop_label">COP 30 min</div>
        <div class="hp2-metric-value" id="realtime_cop_value">—</div>
      </div>
      <div class="hp2-metric-card">
        <div class="hp2-metric-label">Electric</div>
        <div class="hp2-metric-value"><span id="heatpump_elec">—</span><span class="hp2-metric-unit">W</span></div>
      </div>
      <div class="hp2-metric-card">
        <div class="hp2-metric-label">Heat Output</div>
        <div class="hp2-metric-value"><span id="heatpump_heat">—</span><span class="hp2-metric-unit">W</span></div>
      </div>
      <div class="hp2-metric-card">
        <div class="hp2-metric-label">Flow Temp</div>
        <div class="hp2-metric-value"><span id="heatpump_flowT">—</span><span class="hp2-metric-unit">°C</span></div>
      </div>
    </div>

    <!-- RIGHT: CHART AREA -->
    <div class="hp2-chart-area">

      <!-- SUMMARY (bar chart) CONTROLS -->
      <div id="bargraph-controls" class="hp2-controls-row">
        <div class="hp2-pill-group" id="bargraph-nav-btns">
          <button class="hp2-pill" id="bg-prev">&#8592; Prev</button>
          <button class="hp2-pill" id="bg-next">Next &#8594;</button>
        </div>
        <div class="hp2-pill-group" id="bargraph-mode-btns">
          <button class="hp2-pill hp2-mode-pill active" data-mode="combined" title="All data combined">All</button>
          <button class="hp2-pill hp2-mode-pill" data-mode="running" title="When running" style="--mc:#16a34a">&#9654;</button>
          <button class="hp2-pill hp2-mode-pill" data-mode="space" title="Space heating" style="--mc:#ea580c">🏠</button>
          <button class="hp2-pill hp2-mode-pill" data-mode="water" title="Water heating" style="--mc:#0284c7">🚰</button>
          <button class="hp2-pill hp2-mode-pill" data-mode="cooling" title="Cooling" style="--mc:#818cf8">❄</button>
        </div>
        <div class="hp2-pill-group" id="bargraph-period-btns">
          <button class="hp2-pill" data-period="alltime">All Time</button>
          <button class="hp2-pill" data-period="365">Year</button>
          <button class="hp2-pill" data-period="90">3 Months</button>
          <button class="hp2-pill active" data-period="30">Month</button>
          <button class="hp2-pill" data-period="7">Week</button>
          <button class="hp2-pill hp2-pill-live" id="bg-live-btn" title="Jump to live power graph (last 6 hours)">
            <span class="hp2-live-pulse" style="display:inline-block;vertical-align:middle;margin-right:4px"></span>Live
          </button>
        </div>
        <div class="hp2-pill-group">
          <button class="hp2-pill" id="bg-labels-btn" title="Show values on bars">Labels</button>
        </div>
        <span class="hp2-date-label" id="bargraph-date-label"></span>
      </div>

      <!-- DETAIL (power graph) CONTROLS -->
      <div id="powergraph-controls" class="hp2-controls-row" style="display:none">
        <div class="hp2-pill-group">
          <button class="hp2-pill" id="pg-back" title="Back to summary view">&#8592; Summary</button>
          <button class="hp2-pill" id="pg-left" title="Scroll earlier">&#8592; Prev</button>
          <button class="hp2-pill" id="pg-right" title="Scroll later">Next &#8594;</button>
        </div>
        <div class="hp2-pill-group">
          <button class="hp2-pill" id="pg-reset-zoom" title="Reset drag-zoom to pre-zoom view" style="display:none">&#8629; Reset</button>
        </div>
        <div class="hp2-pill-group">
          <button class="hp2-pill" data-pgday="0" title="Today midnight to midnight">Today</button>
          <button class="hp2-pill" data-pgtime="6" title="6 hours ending at current view end">6h</button>
          <button class="hp2-pill" data-pgtime="1" title="1 hour ending at current view end">1h</button>
          <button class="hp2-pill hp2-pill-live" id="pg-live-btn" title="Jump to live data (last 6 hours)">
            <span class="hp2-live-pulse" style="display:inline-block;vertical-align:middle;margin-right:4px"></span>Live
          </button>
          <span class="hp2-live-badge" id="pg-live" style="display:none">LIVE</span>
        </div>
        <span class="hp2-date-label" id="pg-date-label"></span>
      </div>

      <!-- DATA ERROR NOTICE -->
      <div id="data-error" class="hp2-data-error" style="display:none" title="">⚠ Heat meter data error detected</div>

      <!-- CHART CANVAS -->
      <div class="hp2-canvas-wrap">
        <canvas id="hp2-chart"></canvas>
        <div id="hp2-overlay" style="display:none">
          <div id="hp2-overlay-text"></div>
        </div>
      </div>

      <!-- COP IN WINDOW (powergraph) -->
      <div id="window-cop-bar" class="hp2-cop-bar" style="display:none">
        COP in window: <strong id="window-cop">—</strong>
        <span id="window-carnot-cop" class="hp2-muted"></span>
      </div>

      <!-- DETAIL SECTION (powergraph) -->
      <div id="hp2-stats-section" style="display:none">
        <div class="hp2-stats-toggle" id="hp2-stats-toggle">&#9656; Show detail</div>
        <div id="hp2-stats-body" style="display:none">

          <!-- COP per mode -->
          <div class="hp2-cop-modes">
            <div class="hp2-cop-mode active" data-mode="combined">
              <div class="hp2-cop-mode-label">Full window</div>
              <div class="hp2-cop-mode-value" id="cop-combined">—</div>
            </div>
            <div class="hp2-cop-mode" data-mode="when_running">
              <div class="hp2-cop-mode-label">When running</div>
              <div class="hp2-cop-mode-value" id="cop-when_running">—</div>
            </div>
            <div class="hp2-cop-mode" data-mode="space_heating">
              <div class="hp2-cop-mode-label">Space heating</div>
              <div class="hp2-cop-mode-value" id="cop-space_heating">—</div>
            </div>
            <div class="hp2-cop-mode" data-mode="water_heating">
              <div class="hp2-cop-mode-label">Water heating</div>
              <div class="hp2-cop-mode-value" id="cop-water_heating">—</div>
            </div>
          </div>

          <!-- Stats table for selected mode -->
          <table class="hp2-stats-table">
            <thead>
              <tr><th></th><th>Min</th><th>Max</th><th>Mean</th><th>kWh</th></tr>
            </thead>
            <tbody id="hp2-stats-rows"></tbody>
          </table>

          <!-- Summary stats row -->
          <div class="hp2-summary-row">
            <span title="Compressor start cycles in this window">
              Starts: <strong id="hp2-starts">—</strong> (<span id="hp2-starts-hr">—</span>/h)
            </span>
            <span title="Heat lost to defrosts">
              Defrosts: <strong id="hp2-defrost-kwh">—</strong> kWh (<span id="hp2-defrost-prc">—</span>%)
            </span>
            <span title="Weighted average flow temperature (weighted by heat output)">
              WAFT: <strong id="hp2-waft">—</strong>
            </span>
          </div>

          <!-- Advanced options -->
          <div class="hp2-adv-section">
            <div class="hp2-adv-header" id="hp2-adv-header">&#9656; Advanced options</div>
            <div id="hp2-adv-body" style="display:none">

              <div class="hp2-adv-row">
                <label>Standby threshold
                  <input type="number" id="starting_power" value="150" min="0" max="2000" class="hp2-adv-input" style="width:60px"> W
                </label>
              </div>

              <div class="hp2-adv-sep"></div>

              <div class="hp2-adv-row">
                <label><input type="checkbox" id="show_inst_cop"> Instantaneous COP</label>
                <div class="hp2-adv-opts" id="inst_cop_options" style="display:none">
                  Valid range: <input type="number" id="inst_cop_min" value="0.5" step="0.5" min="0" max="20" class="hp2-adv-input" style="width:45px">
                  &ndash; <input type="number" id="inst_cop_max" value="10.0" step="0.5" min="0" max="20" class="hp2-adv-input" style="width:45px">
                </div>
              </div>

              <div class="hp2-adv-row">
                <label><input type="checkbox" id="show_defrosts"> Show defrosts / heat lost</label>
              </div>

              <div class="hp2-adv-sep"></div>

              <div class="hp2-adv-row">
                <label><input type="checkbox" id="show_carnot"> Carnot simulation</label>
                <div class="hp2-adv-opts" id="carnot_options" style="display:none">
                  Condensing <input type="number" id="carnot_condensing" value="2" step="1" class="hp2-adv-input" style="width:40px">K
                  &nbsp;Evaporating <input type="number" id="carnot_evaporator" value="-6" step="1" class="hp2-adv-input" style="width:40px">K
                  &nbsp;Factor <input type="number" id="carnot_factor" value="0.47" step="0.01" min="0.1" max="1.0" class="hp2-adv-input" style="width:50px">
                </div>
              </div>

              <div class="hp2-adv-row" id="prc_carnot_row">
                <label>
                  <input type="checkbox" id="show_prc_carnot" disabled>
                  % of Carnot COP <small class="hp2-muted">(enable Carnot simulation first)</small>
                </label>
              </div>

              <div class="hp2-adv-sep"></div>

              <div class="hp2-adv-row hp2-adv-soon">Emitter spec &amp; system volume <small>— coming soon</small></div>
              <div class="hp2-adv-row hp2-adv-soon">DHW Standby Heat Loss Coefficient <small>— coming soon</small></div>

            </div>
          </div>

        </div>
      </div>

      <!-- BARGRAPH LEGEND (shown in daily summary, never rebuilt) -->
      <div id="hp2-bg-legend" class="hp2-series-toggles" style="display:none">
        <button class="hp2-toggle-btn" data-bg-idx="0" style="border-color:#4a9eff">
          <span class="hp2-toggle-dot" style="background:#4a9eff"></span>
          <span class="hp2-toggle-label">Electricity</span>
          <span class="hp2-toggle-axis">kWh</span>
        </button>
        <button class="hp2-toggle-btn" data-bg-idx="1" style="border-color:#ff6b35">
          <span class="hp2-toggle-dot" style="background:#ff6b35"></span>
          <span class="hp2-toggle-label">Heat Output</span>
          <span class="hp2-toggle-axis">kWh</span>
        </button>
        <button class="hp2-toggle-btn" data-bg-idx="2" style="border-color:#52c785">
          <span class="hp2-toggle-dot" style="background:#52c785"></span>
          <span class="hp2-toggle-label">COP</span>
        </button>
        <button class="hp2-toggle-btn hp2-off" data-bg-idx="3" style="border-color:#818cf8" title="Daily average outside temperature">
          <span class="hp2-toggle-dot" style="background:#818cf8"></span>
          <span class="hp2-toggle-label">Outside Temp</span>
          <span class="hp2-toggle-axis">°C</span>
        </button>
      </div>

      <!-- POWERGRAPH LEGEND + TOGGLES (rebuilt on each load) -->
      <div id="hp2-series-toggles" class="hp2-series-toggles" style="display:none"></div>

    </div><!-- end chart area -->
  </div><!-- end grid -->

  <!-- ALL TIME STATS STRIP -->
  <div class="hp2-stats-strip">
    <div class="hp2-stat-item">
      <div class="hp2-stat-label" id="all_time_history_title">Total since start</div>
    </div>
    <div class="hp2-stat-item">
      <div class="hp2-stat-label">Electricity</div>
      <div class="hp2-stat-value"><span id="total_elec">—</span><span class="hp2-metric-unit">kWh</span></div>
    </div>
    <div class="hp2-stat-item">
      <div class="hp2-stat-label">Heat Output</div>
      <div class="hp2-stat-value"><span id="total_heat">—</span><span class="hp2-metric-unit">kWh</span></div>
    </div>
    <div class="hp2-stat-item">
      <div class="hp2-stat-label">SCOP</div>
      <div class="hp2-stat-value"><span id="total_cop">—</span></div>
    </div>
    <div class="hp2-stat-item" id="boiler_total_bound" style="display:none">
      <div class="hp2-stat-label">Boiler Heat</div>
      <div class="hp2-stat-value"><span id="total_boiler">—</span><span class="hp2-metric-unit">kWh</span></div>
    </div>
    <div class="hp2-stat-item" id="hpm_rank_bound" style="display:none">
      <div class="hp2-stat-label">Community Rank</div>
      <div class="hp2-stat-value">
        <a id="hpm_rank_link" href="#" target="_blank" rel="noopener" class="hp2-hpm-link">
          <span id="hpm_rank">—</span>
          <span class="hp2-hpm-arrow">&#8599;</span>
        </a>
      </div>
      <div class="hp2-stat-sub" id="hpm_avg"></div>
    </div>
  </div>

</div><!-- end hp2-app -->

<!-- CONFIG SECTION (reuse emoncms standard config UI) -->
<section id="app-setup" class="hide pb-3">
  <div class="px-3">
    <div class="row-fluid">
      <div class="span7 xapp-config-description">
        <div class="xapp-config-description-inner text-light">
          <h2 class="app-config-title text-primary"><?php echo tr('My Heatpump 2'); ?></h2>
          <p class="lead">A modernised heat pump dashboard with colour-coded multi-axis graphs, weekly/monthly bar charts, and a clean responsive layout.</p>
          <p><strong class="text-white">Auto configure:</strong> Connects to emoncms feeds with the standard names shown on the right. Use the edit button to select feeds manually.</p>
          <p><strong class="text-white">Cumulative kWh</strong> feeds are created from power feeds via the power_to_kwh input processor.</p>
          <p><strong class="text-white">Share publicly:</strong> Check "public" and ensure associated feeds are also public.</p>
          <button class="btn btn-danger mt-3" id="clear-daily-data" style="display:none">Reload daily data</button>
        </div>
      </div>
      <div class="span5 app-config pt-3"></div>
    </div>
  </div>
</section>

<div class="ajax-loader"></div>

<?php
// Compute SERVER_MIDNIGHT_SHIFT_MS: ms to subtract from UTC midnight to reach
// the server's local midnight.  e.g. BST (UTC+1) → 3600000; UTC → 0.
$tz   = isset($user_timezone) ? $user_timezone : 'UTC';
$now  = new DateTime('now', new DateTimeZone($tz));
$srv  = new DateTime('today', new DateTimeZone($tz));   // local midnight
$utc  = new DateTime('today', new DateTimeZone('UTC')); // UTC midnight
$shift_ms = ($utc->getTimestamp() - $srv->getTimestamp()) * 1000;
?>
<script>
  var apikey = "<?php print $apikey; ?>";
  var session_write = <?php echo $session['write']; ?>;
  config.id = <?php echo $id; ?>;
  config.name = "<?php echo $name; ?>";
  config.public = <?php echo $public; ?>;
  config.db = <?php echo json_encode($config); ?>;
  // Server midnight offset — set before any bargraph date arithmetic runs
  SERVER_MIDNIGHT_SHIFT_MS = <?php echo $shift_ms; ?>;
</script>

<?php $v2=29; ?>
<script src="<?php echo $path; ?>Modules/app/apps/OpenEnergyMonitor/myheatpump2/myheatpump2_process.js?v=<?php echo $v2; ?>"></script>
<script src="<?php echo $path; ?>Modules/app/apps/OpenEnergyMonitor/myheatpump2/myheatpump2_powergraph.js?v=<?php echo $v2; ?>"></script>
<script src="<?php echo $path; ?>Modules/app/apps/OpenEnergyMonitor/myheatpump2/myheatpump2_bargraph.js?v=<?php echo $v2; ?>"></script>
<script src="<?php echo $path; ?>Modules/app/apps/OpenEnergyMonitor/myheatpump2/myheatpump2.js?v=<?php echo $v2; ?>"></script>
