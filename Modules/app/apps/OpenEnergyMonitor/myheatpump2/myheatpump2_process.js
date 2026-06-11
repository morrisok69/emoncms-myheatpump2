// Data processing functions for myheatpump2
// Logic identical to myheatpump_process.js; DOM selectors updated for new layout.

var immersion_kwh = 0;

function process_error_data() {
    var starting_power = parseFloat(document.getElementById('starting_power') ? document.getElementById('starting_power').value : 100);
    var total_error_time = 0;
    var min_error_time = 120;
    var total_error_elec_kwh = 0;
    var power_to_kwh = 1.0 * view.interval / 3600000.0;

    if (feeds["heatpump_error"] != undefined) {
        for (var z in data["heatpump_error"]) {
            let time = data["heatpump_error"][z][0];
            let error = data["heatpump_error"][z][1];
            if (error == 1024) {
                data["heatpump_error"][z] = [time, 1];
                total_error_time += view.interval;
                total_error_elec_kwh += data["heatpump_elec"][z][1] * power_to_kwh;
            } else {
                data["heatpump_error"][z] = [time, 0];
            }
        }
    } else {
        data["heatpump_error"] = [];
        if (data["heatpump_elec"] != undefined && data["heatpump_heat"] != undefined && data["heatpump_flowT"] != undefined && data["heatpump_returnT"] != undefined) {
            var error_state = 0, error_time = 0, error_kwh = 0, error_start_index = 0;
            for (var z in data["heatpump_elec"]) {
                var time = data["heatpump_elec"][z][0];
                var elec = data["heatpump_elec"][z][1];
                var heat = data["heatpump_heat"][z][1];
                var flowT = data["heatpump_flowT"][z][1];
                var returnT = data["heatpump_returnT"][z][1];
                var DT = flowT - returnT;
                if (elec > starting_power && heat == 0 && DT > 1.5 && flowT > 30) {
                    if (error_time == 0) error_start_index = z;
                    error_state = 1; error_time += view.interval; total_error_time += view.interval;
                    let kwh_inc = elec * power_to_kwh;
                    error_kwh += kwh_inc; total_error_elec_kwh += kwh_inc;
                } else {
                    if (error_state == 1 && error_time <= 60) {
                        for (var y = error_start_index; y < z; y++) data["heatpump_error"][y][1] = 0;
                        total_error_time -= error_time; total_error_elec_kwh -= error_kwh;
                    }
                    error_time = 0; error_kwh = 0; error_state = 0;
                }
                data["heatpump_error"].push([time, error_state]);
            }
        }
    }

    var errorDiv = document.getElementById('data-error');
    if (errorDiv) {
        if (total_error_time > min_error_time) {
            errorDiv.style.display = '';
            errorDiv.title = "Heat meter air issue detected for " + (total_error_time / 60).toFixed(0) + " minutes (" + total_error_elec_kwh.toFixed(3) + " kWh). See: https://docs.openenergymonitor.org/heatpumps/removing_air.html";
        } else {
            errorDiv.style.display = 'none';
        }
    }
}

function auto_detect_cooling() {
    data["heatpump_cooling"] = [];
    var heat_kwh = 0, cool_kwh = 0;
    for (var z in data["heatpump_heat"]) {
        let heat = data["heatpump_heat"][z][1];
        if (heat != null && heat >= 0) heat_kwh += heat * view.interval / HOUR;
        else cool_kwh += -1 * heat * view.interval / HOUR;
    }
    if (heat_kwh > cool_kwh * 4) { show_cooling = false; return; }

    var minimum_cooling_time = 300;
    var cool_state = false, cool_start_index = 0, cool_time = 0, total_cool_time = 0;
    for (var z in data["heatpump_heat"]) {
        let time = data["heatpump_heat"][z][0];
        let heat = data["heatpump_heat"][z][1];
        if (heat != null && heat < 0) {
            if (cool_time == 0) cool_start_index = z;
            cool_state = true; cool_time += view.interval; total_cool_time += view.interval;
        } else {
            if (cool_state && cool_time <= minimum_cooling_time) {
                for (var y = cool_start_index; y < z; y++) data["heatpump_cooling"][y][1] = 0;
            }
            cool_time = 0; cool_state = false;
        }
        data["heatpump_cooling"].push([time, cool_state]);
    }
    show_cooling = (total_cool_time > 0);
}

function process_stats() {
    stats = { combined:{}, when_running:{}, space_heating:{}, water_heating:{}, cooling:{} };
    var unit_dhw = config.app.heatpump_dhwT_unit ? (config.app.heatpump_dhwT_unit.value || '°C') : '°C';
    var name_dhw = (unit_dhw == '°C') ? "DHW Temperature" : "DHW Charge";
    var feed_options = {
        "heatpump_elec": { name: "HP electric consumption", unit: "W", dp: 0 },
        "heatpump_heat": { name: "HP heat output", unit: "W", dp: 0 },
        "immersion_elec": { name: "Immersion/backup", unit: "W", dp: 0 },
        "boiler_heat": { name: "Boiler heat output", unit: "W", dp: 0 },
        "heatpump_flowT": { name: "Flow temperature", unit: "°C", dp: 1 },
        "heatpump_returnT": { name: "Return temperature", unit: "°C", dp: 1 },
        "heatpump_outsideT": { name: "Outside temperature", unit: "°C", dp: 1 },
        "heatpump_roomT": { name: "Room temperature", unit: "°C", dp: 1 },
        "heatpump_targetT": { name: "Target temperature", unit: "°C", dp: 1 },
        "heatpump_flowrate": { name: "Flow rate", unit: "", dp: 3 },
        "heatpump_dhwT": { name: name_dhw, unit: unit_dhw, dp: 1 }
    };
    var keys = Object.keys(feed_options).filter(k => data[k] != undefined);
    for (var z in keys) {
        let key = keys[z];
        for (var x in stats) {
            stats[x][key] = { sum:0, count:0, mean:null, kwh:null, minval:null, maxval:null };
        }
    }
    var starting_power = parseFloat(document.getElementById('starting_power') ? document.getElementById('starting_power').value : 100);
    var dhw_enable = (data["heatpump_dhw"] != undefined);
    var cooling_enable = (data["heatpump_cooling"] != undefined);
    for (var z in data["heatpump_elec"]) {
        let power = data["heatpump_elec"][z][1];
        let dhw = dhw_enable && data["heatpump_dhw"][z] ? data["heatpump_dhw"][z][1] : false;
        let cool = cooling_enable && data["heatpump_cooling"][z] ? data["heatpump_cooling"][z][1] : false;
        for (var i in keys) {
            let key = keys[i];
            if (data[key][z] != undefined) {
                let value = data[key][z][1];
                if (value != null) {
                    if (cool && key == "heatpump_heat") value = -1 * value;
                    stats.combined[key].sum += value; stats.combined[key].count++;
                    stats_min_max_hp2('combined', key, value);
                    if (power != null && power >= starting_power) {
                        stats.when_running[key].sum += value; stats.when_running[key].count++;
                        stats_min_max_hp2('when_running', key, value);
                        if (cool) { stats.cooling[key].sum += value; stats.cooling[key].count++; stats_min_max_hp2('cooling', key, value); }
                        else if (dhw_enable) {
                            if (dhw) { stats.water_heating[key].sum += value; stats.water_heating[key].count++; stats_min_max_hp2('water_heating', key, value); }
                            else { stats.space_heating[key].sum += value; stats.space_heating[key].count++; stats_min_max_hp2('space_heating', key, value); }
                        }
                    }
                }
            }
        }
    }
    for (var x in stats) {
        for (var z in keys) {
            let key = keys[z];
            stats[x][key].mean = (stats[x][key].count > 0) ? stats[x][key].sum / stats[x][key].count : null;
            stats[x][key].diff = (stats[x][key].minval != null && stats[x][key].maxval != null) ? stats[x][key].maxval - stats[x][key].minval : null;
        }
    }
    return stats;
}

function stats_min_max_hp2(category, key, value) {
    if (stats[category][key].minval == null || value < stats[category][key].minval) stats[category][key].minval = value;
    if (stats[category][key].maxval == null || value > stats[category][key].maxval) stats[category][key].maxval = value;
}

function calculate_window_cops() {
    cop_stats = { combined:{elec_kwh:0,heat_kwh:0}, when_running:{elec_kwh:0,heat_kwh:0}, space_heating:{elec_kwh:0,heat_kwh:0}, water_heating:{elec_kwh:0,heat_kwh:0}, cooling:{elec_kwh:0,heat_kwh:0} };
    if (data["heatpump_elec"] == undefined || data["heatpump_heat"] == undefined) return;
    var starting_power = parseFloat(document.getElementById('starting_power') ? document.getElementById('starting_power').value : 100);
    var dhw_enable = (data["heatpump_dhw"] != undefined);
    var cooling_enable = (data["heatpump_cooling"] != undefined);
    var power_to_kwh = view.interval / 3600000;
    for (var z in data["heatpump_elec"]) {
        let elec = data["heatpump_elec"][z][1], heat = data["heatpump_heat"][z][1];
        let dhw = dhw_enable && data["heatpump_dhw"][z] ? data["heatpump_dhw"][z][1] : false;
        let cool = cooling_enable && data["heatpump_cooling"][z] ? data["heatpump_cooling"][z][1] : false;
        if (elec != null && heat != null) {
            if (cool) heat = -1 * heat;
            cop_stats.combined.elec_kwh += elec * power_to_kwh; cop_stats.combined.heat_kwh += heat * power_to_kwh;
            if (elec >= starting_power) {
                cop_stats.when_running.elec_kwh += elec * power_to_kwh; cop_stats.when_running.heat_kwh += heat * power_to_kwh;
                if (cool) { cop_stats.cooling.elec_kwh += elec * power_to_kwh; cop_stats.cooling.heat_kwh += heat * power_to_kwh; }
                else if (dhw_enable) {
                    if (dhw) { cop_stats.water_heating.elec_kwh += elec * power_to_kwh; cop_stats.water_heating.heat_kwh += heat * power_to_kwh; }
                    else { cop_stats.space_heating.elec_kwh += elec * power_to_kwh; cop_stats.space_heating.heat_kwh += heat * power_to_kwh; }
                }
            }
        }
    }
    for (var category in cop_stats) {
        let cop = cop_stats[category].elec_kwh > 0 ? cop_stats[category].heat_kwh / cop_stats[category].elec_kwh : 0;
        let cop_el = document.querySelector('.cop_' + category);
        if (cop_el) { cop_el.textContent = cop > 0 ? cop.toFixed(2) : '---'; }
    }
    let copEl = document.getElementById('window-cop');
    let combinedCop = cop_stats.combined.elec_kwh > 0 ? (cop_stats.combined.heat_kwh / cop_stats.combined.elec_kwh).toFixed(2) : '---';
    if (copEl) copEl.textContent = combinedCop;
}

function remove_null_values(data, interval) {
    var last_valid_pos = 0;
    for (var pos = 0; pos < data.length; pos++) {
        if (data[pos][1] != null) {
            let null_time = (pos - last_valid_pos) * interval;
            if (null_time < 900) {
                for (var x = last_valid_pos + 1; x < pos; x++) data[x][1] = data[last_valid_pos][1];
            }
            last_valid_pos = pos;
        }
    }
    return data;
}

function process_aux() {
    if (data["immersion_elec"] != undefined) {
        var power_to_kwh = view.interval / HOUR;
        immersion_kwh = 0;
        for (var z in data["immersion_elec"]) {
            let v = data["immersion_elec"][z][1];
            if (v != null) immersion_kwh += v * power_to_kwh;
        }
    }
}
