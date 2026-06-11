<?php

function myheatpump2_process_weighted_averages($feed, $app, $start, $end) {

    $interval = 120;

    $flowT_data = $feed->get_data($app->config->heatpump_flowT,$start,$end,$interval,1,"UTC","notime");
    $returnT_data = $feed->get_data($app->config->heatpump_returnT,$start,$end,$interval,1,"UTC","notime");
    $outsideT_data = $feed->get_data($app->config->heatpump_outsideT,$start,$end,$interval,1,"UTC","notime");
    $heat_data = $feed->get_data($app->config->heatpump_heat,$start,$end,$interval,1,"UTC","notime");
    $elec_data = $feed->get_data($app->config->heatpump_elec,$start,$end,$interval,1,"UTC","notime");
    $power_to_kwh = $interval / 3600000;

    $npoints = count($flowT_data);

    $flowT_weighted_sum = 0; $elec_weighted_sum = 0; $heat_weighted_sum = 0;
    $flowT_minus_outsideT_weighted_sum = 0; $outsideT_weighted_sum = 0; $dt_weighted_sum = 0;
    $kwh_heat = 0; $kwh_elec = 0; $kwh_carnot_elec = 0;
    $time_on = 0; $time_total = 0; $cycle_count = 0;
    $kwh_elec_running = 0; $kwh_heat_running = 0;

    if ($npoints<100) {
        return array("success" => false, "message" => "Not enough data points");
    }

    $flowT_data = myheatpump2_waft_remove_null($flowT_data, $interval);
    $returnT_data = myheatpump2_waft_remove_null($returnT_data, $interval);
    $outsideT_data = myheatpump2_waft_remove_null($outsideT_data, $interval);
    $heat_data = myheatpump2_waft_remove_null($heat_data, $interval);
    $elec_data = myheatpump2_waft_remove_null($elec_data, $interval);

    $starting_power = 200;
    for ($i=0; $i<$npoints; $i++) {
        $heat = $heat_data[$i]; $elec = $elec_data[$i];
        $flowT = $flowT_data[$i]; $returnT = $returnT_data[$i]; $outsideT = $outsideT_data[$i];
        if ($heat===null||$elec===null||$flowT===null||$returnT===null||$outsideT===null) continue;
        if ($elec<0) $elec = 0;
        if ($heat<0) $heat = 0;
        $dt = $flowT - $returnT;
        $condensor = $flowT + 2 + 273.15; $evaporator = $outsideT - 6 + 273.15; $carnot_dt = $condensor - $evaporator;
        $ideal_carnot = ($carnot_dt>0) ? $condensor/$carnot_dt : 0;
        $cop = ($elec>0) ? $heat/$elec : 0;
        $flowT_weighted_sum += $heat*$flowT*$power_to_kwh;
        $elec_weighted_sum += $elec*$elec*$power_to_kwh;
        $heat_weighted_sum += $heat*$heat*$power_to_kwh;
        $dt_weighted_sum += $heat*$dt*$power_to_kwh;
        $outsideT_weighted_sum += $heat*$outsideT*$power_to_kwh;
        $flowT_minus_outsideT_weighted_sum += $heat*($flowT-$outsideT)*$power_to_kwh;
        if ($dt>1 && $heat>0 && $ideal_carnot>0) {
            if ($cycle_state == 0) $cycle_count++;
            $cycle_state = 1;
            $kwh_carnot_elec += ($heat/$ideal_carnot)*$power_to_kwh;
            $kwh_elec_running += $elec*$power_to_kwh; $kwh_heat_running += $heat*$power_to_kwh;
            $time_on += $interval;
        } else { $cycle_state = 0; }
        $kwh_heat += $heat*$power_to_kwh; $kwh_elec += $elec*$power_to_kwh;
        $time_total += $interval;
    }

    $waft = round($flowT_weighted_sum/$kwh_heat,2);
    $waot = round($outsideT_weighted_sum/$kwh_heat,2);
    $wafmo = round($flowT_minus_outsideT_weighted_sum/$kwh_heat,2);
    $wadt = round($dt_weighted_sum/$kwh_heat,2);
    $waelec = round($elec_weighted_sum/$kwh_elec,2);
    $waheat = round($heat_weighted_sum/$kwh_heat,2);
    $cop = $kwh_heat/$kwh_elec;
    $time_off = $time_total - $time_on;
    $time_off_prc = round(100*$time_off/$time_total,2);
    $wa_prc_carnot = ($kwh_elec_running>0&&$kwh_carnot_elec>0) ? round(100*($kwh_heat_running/$kwh_elec_running)/($kwh_heat_running/$kwh_carnot_elec),2) : 0;

    return array(
        "start"=>$start,"end"=>$end,"days"=>($end-$start)/(24*3600),
        "waft"=>$waft,"waot"=>$waot,"wafmo"=>$wafmo,"wadt"=>$wadt,
        "waelec"=>$waelec,"waheat"=>$waheat,"wa_prc_carnot"=>$wa_prc_carnot,
        "prc_time_off"=>$time_off_prc,"cycle_count"=>$cycle_count
    );
}

function myheatpump2_waft_remove_null($data, $interval) {
    $last_valid_pos = 0;
    for ($pos = 0; $pos < count($data); $pos++) {
        if ($data[$pos] !== null) {
            $null_time = ($pos - $last_valid_pos) * $interval;
            if ($null_time < 900) {
                for ($x = $last_valid_pos + 1; $x < $pos; $x++) { $data[$x] = $data[$last_valid_pos]; }
            }
            $last_valid_pos = $pos;
        }
    }
    return $data;
}
