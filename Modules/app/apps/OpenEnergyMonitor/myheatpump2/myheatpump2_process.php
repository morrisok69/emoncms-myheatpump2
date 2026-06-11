<?php

// Identical logic to myheatpump_process.php but namespaced as myheatpump2_
// to avoid PHP function redeclaration if both modules are loaded in the same request.

function myheatpump2_process_error_data($data, $interval, $starting_power) {
    $total_error_time = 0;
    $min_error_time = 120;
    $total_error_elec_kwh = 0;
    $power_to_kwh = 1.0 * $interval / 3600000.0;

    if ($data["heatpump_error"]!=false) {
        foreach ($data["heatpump_error"] as $z => $error) {
            if ($error == 1024) {
                $data["heatpump_error"][$z] = 1;
                $total_error_time += $interval;
                $total_error_elec_kwh += $data["heatpump_elec"][$z] * $power_to_kwh;
            } else {
                $data["heatpump_error"][$z] = 0;
            }
        }
    } else {
        $data["heatpump_error"] = [];
        if (isset($data["heatpump_elec"]) && isset($data["heatpump_heat"]) && isset($data["heatpump_flowT"]) && isset($data["heatpump_returnT"])) {
            if ($data["heatpump_heat"]==false || $data["heatpump_flowT"]==false || $data["heatpump_returnT"]==false) {
                return array("air" => 0, "air_kwh" => 0);
            }
            $error_state = 0; $error_time = 0; $error_kwh = 0;
            foreach ($data["heatpump_elec"] as $z => $elec) {
                $heat = $data["heatpump_heat"][$z];
                $flowT = $data["heatpump_flowT"][$z];
                $returnT = $data["heatpump_returnT"][$z];
                $DT = $flowT - $returnT;
                if ($elec > $starting_power && $heat == 0 && $DT > 1.5 && $flowT > 30) {
                    $error_state = 1; $error_time += $interval; $total_error_time += $interval;
                    $kwh_inc = $elec * $power_to_kwh;
                    $error_kwh += $kwh_inc; $total_error_elec_kwh += $kwh_inc;
                } else {
                    if ($error_state == 1 && $error_time <= 60) {
                        $total_error_time -= $error_time; $total_error_elec_kwh -= $error_kwh;
                    }
                    $error_state = 0; $error_time = 0; $error_kwh = 0;
                }
            }
        }
    }
    if ($total_error_time < $min_error_time) { $total_error_time = 0; $total_error_elec_kwh = 0; }
    if ($total_error_time == 0) { $total_error_time = null; $total_error_elec_kwh = null; }
    return array("air" => $total_error_time, "air_kwh" => $total_error_elec_kwh);
}

function myheatpump2_auto_detect_cooling($data, $interval) {
    if (!isset($data["heatpump_heat"])) return false;
    $heat_kwh = 0; $cool_kwh = 0;
    foreach ($data["heatpump_heat"] as $z => $heat) {
        if ($heat !== null && $heat >= 0) { $heat_kwh += $heat * $interval / 3600; }
        else { $cool_kwh += -1 * $heat * $interval / 3600; }
    }
    if ($heat_kwh > $cool_kwh*4) return false;
    $miniumum_cooling_time = 300;
    $data_heatpump_cooling = [];
    $cool_state = false; $cool_start_index = 0; $cool_time = 0;
    foreach ($data["heatpump_heat"] as $z => $heat) {
        if ($heat !== null && $heat < 0) {
            if ($cool_time == 0) $cool_start_index = $z;
            $cool_state = true; $cool_time += $interval;
        } else {
            if ($cool_state && $cool_time <= $miniumum_cooling_time) {
                for ($y = $cool_start_index; $y < $z; $y++) { $data_heatpump_cooling[$y] = 0; }
            }
            $cool_time = 0; $cool_state = false;
        }
        $data_heatpump_cooling[] = $cool_state;
    }
    return $data_heatpump_cooling;
}

function get_heatpump2_stats($feed,$app,$start,$end,$starting_power,$timezone = 'Europe/London') {
    if ($end===null || $start===null) {
        $date = new DateTime();
        $date->setTimezone(new DateTimeZone($timezone));
        $date->modify("midnight");
        $end = $date->getTimestamp();
        $date->modify("-30 day");
        $start = $date->getTimestamp();
    } else {
        $start = myheatpump2_convert_time($start,$timezone);
        $end = myheatpump2_convert_time($end,$timezone);
    }

    if ($end<=$start) return array('success'=>false, 'message'=>"Request end time before start time");

    $period = $end-$start;
    if ($period<=3600*24*7) { $interval = 10; }
    else if ($period<=3600*24*14) { $interval = 20; }
    else if ($period<=3600*24*21) { $interval = 30; }
    else if ($period<=3600*24*42) { $interval = 60; }
    else if ($period<=3600*24*90) { $interval = 120; }
    else { return array('success'=>false, 'message'=>"period to large"); }

    if (!isset($app->config->heatpump_elec) || $app->config->heatpump_elec<1) return array('success'=>false, 'message'=>"Missing electricity consumption feed");

    $data = array();
    $feeds = array("heatpump_elec","heatpump_flowT","heatpump_returnT","heatpump_outsideT","heatpump_roomT","heatpump_heat","heatpump_dhw","heatpump_error","heatpump_cooling","immersion_elec","boiler_heat");
    foreach ($feeds as $key) {
        $data[$key] = false;
        if (isset($app->config->$key) && $app->config->$key>0) {
            $data[$key] = $feed->get_data($app->config->$key,$start,$end-$interval,$interval,1,$timezone,"notime");
            $data[$key] = myheatpump2_remove_null_values($data[$key],$interval);
        }
    }

    $errors = myheatpump2_process_error_data($data, $interval, $starting_power);

    if ($data["heatpump_cooling"]==false && isset($app->config->auto_detect_cooling) && $app->config->auto_detect_cooling) {
        $data["heatpump_cooling"] = myheatpump2_auto_detect_cooling($data, $interval);
    }

    $immersion_kwh = myheatpump2_process_aux($data, $interval);
    $boiler_kwh = myheatpump2_process_boiler($data, $interval);
    $cop_stats = myheatpump2_calculate_window_cops($data, $interval, $starting_power);
    $stats = myheatpump2_process_stats($data, $interval, $starting_power);

    foreach ($stats as $category => $val) {
        $cop_stats[$category]["elec_mean"] = $stats[$category]["elec"]["mean"];
        $cop_stats[$category]["heat_mean"] = $stats[$category]["heat"]["mean"];
        $cop_stats[$category]["flowT_mean"] = $stats[$category]["flowT"]["mean"];
        $cop_stats[$category]["returnT_mean"] = $stats[$category]["returnT"]["mean"];
        $cop_stats[$category]["outsideT_mean"] = $stats[$category]["outsideT"]["mean"];
        $cop_stats[$category]["roomT_mean"] = $stats[$category]["roomT"]["mean"];
    }

    $ideal_carnot_heat_mean = myheatpump2_carnot_simulator($data, $starting_power);
    foreach ($stats as $category => $val) {
        $cop_stats[$category]["prc_carnot"] = null;
        if ($ideal_carnot_heat_mean!==false) {
            if ($ideal_carnot_heat_mean[$category]!==null && $ideal_carnot_heat_mean[$category]>0) {
                $cop_stats[$category]["prc_carnot"] = number_format(100 * $stats[$category]["heat"]["mean"] / $ideal_carnot_heat_mean[$category],3,'.','')*1;
            }
        }
    }

    $cop_stats["combined"]["cooling_kwh"] = myheatpump2_process_defrosts($data,$interval);
    $cop_stats["weighted"] = myheatpump2_process_weighted_average_stats($data, $interval);
    $starts_result = myheatpump2_compressor_starts($data, $interval, $starting_power);
    $cop_stats["combined"]["starts"] = $starts_result["starts"];
    $cop_stats["combined"]["starts_per_hour"] = number_format($starts_result["starts_per_hour"],2,'.','')*1;

    $elec_kwh = 0;
    if (isset($app->config->heatpump_elec_kwh)) {
        $elec_kwh = myheatpump2_get_cumulative_kwh($feed,$app->config->heatpump_elec_kwh,$start,$end);
    }
    $heat_kwh = 0;
    if (isset($app->config->heatpump_heat_kwh)) {
        $heat_kwh = myheatpump2_get_cumulative_kwh($feed,$app->config->heatpump_heat_kwh,$start,$end);
    }

    $cop = null;
    if ($elec_kwh>0) { $cop = $heat_kwh / $elec_kwh; }
    if ($elec_kwh!==null) $elec_kwh = number_format($elec_kwh,4,'.','')*1;
    if ($heat_kwh!==null) $heat_kwh = number_format($heat_kwh,4,'.','')*1;
    if ($cop!==null) $cop = number_format($cop,3,'.','')*1;

    $cop_stats["from_energy_feeds"] = array("elec_kwh" => $elec_kwh, "heat_kwh" => $heat_kwh, "cop" => $cop);

    return [
      "start"=>(int)$start, "end"=>(int)$end, "interval"=>(int)$interval,
      "stats"=>$cop_stats,
      "quality"=>[
        "elec"=>myheatpump2_get_quality($data["heatpump_elec"]),
        "heat"=>myheatpump2_get_quality($data["heatpump_heat"]),
        "flowT"=>myheatpump2_get_quality($data["heatpump_flowT"]),
        "returnT"=>myheatpump2_get_quality($data["heatpump_returnT"]),
        "outsideT"=>myheatpump2_get_quality($data["heatpump_outsideT"]),
        "roomT"=>myheatpump2_get_quality($data["heatpump_roomT"])
      ],
      "errors" => $errors, "immersion_kwh" => $immersion_kwh, "boiler_kwh" => $boiler_kwh
    ];
}

function myheatpump2_process_stats($data, $interval, $starting_power) {
    $stats = ['combined'=>[],'running'=>[],'space'=>[],'water'=>[],'cooling'=>[]];
    $feed_options = [
        "elec"=>["name"=>"Electric consumption","unit"=>"W","dp"=>1],
        "heat"=>["name"=>"Heat output","unit"=>"W","dp"=>1],
        "flowT"=>["name"=>"Flow temperature","unit"=>"°C","dp"=>2],
        "returnT"=>["name"=>"Return temperature","unit"=>"°C","dp"=>2],
        "outsideT"=>["name"=>"Outside temperature","unit"=>"°C","dp"=>2],
        "roomT"=>["name"=>"Room temperature","unit"=>"°C","dp"=>2],
    ];
    foreach ($feed_options as $key => $props) {
        foreach ($stats as $x => $val) {
            $stats[$x][$key] = ['sum'=>0,'count'=>0,'mean'=>null,'kwh'=>null];
        }
    }
    $dhw_enable = (isset($data["heatpump_dhw"]) && $data["heatpump_dhw"] != false);
    $cooling_enable = (isset($data["heatpump_cooling"]) && $data["heatpump_cooling"] != false);
    for ($z = 0; $z < count($data["heatpump_elec"]); $z++) {
        $power = $data["heatpump_elec"][$z];
        $dhw = ($dhw_enable && isset($data["heatpump_dhw"][$z])) ? $data["heatpump_dhw"][$z] : false;
        $cool = ($cooling_enable && isset($data["heatpump_cooling"][$z])) ? $data["heatpump_cooling"][$z] : false;
        foreach ($feed_options as $key => $props) {
            if (isset($data["heatpump_".$key][$z])) {
                $value = $data["heatpump_".$key][$z];
                if ($value !== null) {
                    if ($cool && $key == "heat") $value = -1 * $value;
                    $stats['combined'][$key]['sum'] += $value; $stats['combined'][$key]['count']++;
                    if ($power !== null && $power >= $starting_power) {
                        $stats['running'][$key]['sum'] += $value; $stats['running'][$key]['count']++;
                        if ($cool) { $stats['cooling'][$key]['sum'] += $value; $stats['cooling'][$key]['count']++; }
                        else if ($dhw_enable) {
                            if ($dhw) { $stats['water'][$key]['sum'] += $value; $stats['water'][$key]['count']++; }
                            else { $stats['space'][$key]['sum'] += $value; $stats['space'][$key]['count']++; }
                        }
                    }
                }
            }
        }
    }
    foreach ($stats as $x => $val) {
        foreach ($feed_options as $key => $props) {
            $stats[$x][$key]["mean"] = ($stats[$x][$key]["count"]>0) ? $stats[$x][$key]["sum"]/$stats[$x][$key]["count"] : null;
            if ($props["unit"]=="W" && $stats[$x][$key]["mean"]!==null) {
                $stats[$x][$key]["kwh"] = number_format(($stats[$x][$key]["mean"]*$stats[$x][$key]["count"]*$interval)/3600000,4,".","")*1;
            } else { unset($stats[$x][$key]["kwh"]); }
            unset($stats[$x][$key]["sum"]); unset($stats[$x][$key]["count"]);
            if ($stats[$x][$key]["mean"]!==null) $stats[$x][$key]["mean"] = number_format($stats[$x][$key]["mean"],$props["dp"],".","")*1;
        }
    }
    return $stats;
}

function myheatpump2_remove_null_values($data, $interval) {
    $last_valid_pos = 0;
    for ($pos = 0; $pos < count($data); $pos++) {
        if (isset($data[$pos]) && $data[$pos] !== null) {
            $null_time = ($pos - $last_valid_pos) * $interval;
            if ($null_time < 900) {
                for ($x = $last_valid_pos + 1; $x < $pos; $x++) { $data[$x] = $data[$last_valid_pos]; }
            }
            $last_valid_pos = $pos;
        }
    }
    return $data;
}

function myheatpump2_get_quality($data) {
    if (!is_array($data)) return 0;
    $count = count($data);
    if ($count<1) return 0;
    if (!array_key_exists(0, $data)) return 0;
    $null_count = 0;
    for ($pos = 0; $pos < $count; $pos++) { if (is_null($data[$pos])) $null_count++; }
    return number_format(100*(1-($null_count/$count)),3,'.','')*1;
}

function myheatpump2_calculate_window_cops($data, $interval, $starting_power) {
    $cop_stats = array("combined"=>[],"running"=>[],"space"=>[],"water"=>[],"cooling"=>[]);
    foreach ($cop_stats as $category => $value) {
        $cop_stats[$category] = ["elec_kwh"=>0,"heat_kwh"=>0,"data_length"=>0,"cop"=>null];
    }
    if (!isset($data["heatpump_elec"]) || !isset($data["heatpump_heat"])) return $cop_stats;
    if (!is_array($data["heatpump_elec"]) || !is_array($data["heatpump_heat"])) return $cop_stats;
    $dhw_enable = (isset($data["heatpump_dhw"]) && $data["heatpump_dhw"] != false);
    $cooling_enable = (isset($data["heatpump_cooling"]) && $data["heatpump_cooling"] != false);
    $power_to_kwh = 1.0 * $interval / 3600000.0;
    foreach ($data["heatpump_elec"] as $z => $elec_data) {
        $elec = $data["heatpump_elec"][$z]; $heat = $data["heatpump_heat"][$z];
        $dhw = ($dhw_enable && isset($data["heatpump_dhw"][$z])) ? $data["heatpump_dhw"][$z] : false;
        $cool = ($cooling_enable && isset($data["heatpump_cooling"][$z])) ? $data["heatpump_cooling"][$z] : false;
        if ($elec !== null && $heat !== null && $elec>=0) {
            if ($cool) $heat = -1 * $heat;
            $cop_stats["combined"]["elec_kwh"] += $elec*$power_to_kwh; $cop_stats["combined"]["heat_kwh"] += $heat*$power_to_kwh; $cop_stats["combined"]["data_length"] += $interval;
            if ($elec >= $starting_power) {
                $cop_stats["running"]["elec_kwh"] += $elec*$power_to_kwh; $cop_stats["running"]["heat_kwh"] += $heat*$power_to_kwh; $cop_stats["running"]["data_length"] += $interval;
                if ($cool) { $cop_stats["cooling"]["elec_kwh"] += $elec*$power_to_kwh; $cop_stats["cooling"]["heat_kwh"] += $heat*$power_to_kwh; $cop_stats["cooling"]["data_length"] += $interval; }
                else if ($dhw_enable) {
                    if ($dhw) { $cop_stats["water"]["elec_kwh"] += $elec*$power_to_kwh; $cop_stats["water"]["heat_kwh"] += $heat*$power_to_kwh; $cop_stats["water"]["data_length"] += $interval; }
                    else { $cop_stats["space"]["elec_kwh"] += $elec*$power_to_kwh; $cop_stats["space"]["heat_kwh"] += $heat*$power_to_kwh; $cop_stats["space"]["data_length"] += $interval; }
                }
            }
        }
    }
    foreach ($cop_stats as $category => $stats) {
        $cop_stats[$category]["cop"] = ($cop_stats[$category]["elec_kwh"]>0) ? number_format($cop_stats[$category]["heat_kwh"]/$cop_stats[$category]["elec_kwh"],3,".","")*1 : 0;
        $cop_stats[$category]["elec_kwh"] = number_format($cop_stats[$category]["elec_kwh"],4,".","")*1;
        $cop_stats[$category]["heat_kwh"] = number_format($cop_stats[$category]["heat_kwh"],4,".","")*1;
        if ($cop_stats[$category]["data_length"] == 0) { $cop_stats[$category]["elec_kwh"] = null; $cop_stats[$category]["heat_kwh"] = null; $cop_stats[$category]["cop"] = null; }
    }
    return $cop_stats;
}

function myheatpump2_carnot_simulator($data, $starting_power) {
    if (!isset($data["heatpump_elec"]) || $data["heatpump_elec"]==false) return false;
    if (!isset($data["heatpump_heat"]) || $data["heatpump_heat"]==false) return false;
    if (!isset($data["heatpump_flowT"]) || $data["heatpump_flowT"]==false) return false;
    if (!isset($data["heatpump_returnT"]) || $data["heatpump_returnT"]==false) return false;
    if (!isset($data["heatpump_outsideT"]) || $data["heatpump_outsideT"]==false) return false;
    $dhw_enable = (isset($data["heatpump_dhw"]) && $data["heatpump_dhw"] != false);
    $cooling_enable = (isset($data["heatpump_cooling"]) && $data["heatpump_cooling"] != false);
    $condensing_offset = 2; $evaporator_offset = -6;
    $combined_sum = 0; $combined_n = 0; $running_sum = 0; $running_n = 0;
    $space_sum = 0; $space_n = 0; $water_sum = 0; $water_n = 0;
    $ambientT = null;
    foreach ($data["heatpump_elec"] as $z => $value) {
        $elec = $data["heatpump_elec"][$z]; $heat = $data["heatpump_heat"][$z];
        $flowT = $data["heatpump_flowT"][$z]; $returnT = $data["heatpump_returnT"][$z];
        if (isset($data["heatpump_outsideT"][$z]) && $data["heatpump_outsideT"][$z] !== null) $ambientT = $data["heatpump_outsideT"][$z];
        $cool = ($cooling_enable && isset($data["heatpump_cooling"][$z])) ? $data["heatpump_cooling"][$z] : false;
        $dhw = ($dhw_enable && isset($data["heatpump_dhw"][$z])) ? $data["heatpump_dhw"][$z] : false;
        if ($elec===null||$heat===null||$flowT===null||$returnT===null||$ambientT===null) continue;
        if ($cool) $heat = -1 * $heat;
        $a = $flowT+$condensing_offset+273; $b = $a-($ambientT+$evaporator_offset+273);
        $carnot_COP = ($b!=0) ? $a/$b : 0;
        if ($elec!==null && $carnot_COP!==null) {
            if ($elec<$starting_power) $elec = 0;
            $ideal_carnot_heat = $elec*$carnot_COP;
            $DT = $flowT-$returnT;
            if ($DT<-0.2 && $cool===false) $ideal_carnot_heat *= -1;
            $combined_sum += $ideal_carnot_heat; $combined_n++;
            if ($elec >= $starting_power) {
                $running_sum += $ideal_carnot_heat; $running_n++;
                if ($dhw_enable) { if ($dhw) { $water_sum += $ideal_carnot_heat; $water_n++; } else { $space_sum += $ideal_carnot_heat; $space_n++; } }
            }
        }
    }
    return array(
        "combined" => ($combined_n>0) ? round($combined_sum/$combined_n) : null,
        "running" => ($running_n>0) ? round($running_sum/$running_n) : null,
        "space" => ($space_n>0) ? round($space_sum/$space_n) : null,
        "water" => ($water_n>0) ? round($water_sum/$water_n) : null,
        "cooling" => null
    );
}

function myheatpump2_process_defrosts($data, $interval) {
    $power_to_kwh = 1.0 * $interval / 3600000.0;
    $total_negative_heat_kwh = 0;
    if (isset($data["heatpump_heat"]) && is_array($data["heatpump_heat"])) {
        foreach ($data["heatpump_heat"] as $z => $value) {
            if ($value !== null && $value < 0) $total_negative_heat_kwh += -1 * $value * $power_to_kwh;
        }
    }
    return number_format($total_negative_heat_kwh,3,'.','')*1;
}

function myheatpump2_compressor_starts($data, $interval, $starting_power) {
    $state = null; $last_state = null; $starts = 0; $time_elapsed = 0;
    foreach ($data["heatpump_elec"] as $z => $value) {
        $elec = $data["heatpump_elec"][$z];
        if ($elec !== null) {
            $last_state = $state;
            $state = ($elec >= $starting_power) ? 1 : 0;
            if ($last_state===0 && $state===1) $starts++;
            $time_elapsed += $interval;
        }
    }
    $hours = $time_elapsed / 3600;
    return array("starts"=>$starts, "starts_per_hour"=>($hours>0)?$starts/$hours:0);
}

function myheatpump2_get_cumulative_kwh($feed,$feedid,$start,$end) {
    $meta = $feed->get_meta($feedid);
    if ($meta->start_time>$start) $start = $meta->start_time;
    if ($meta->end_time<$end) $end = $meta->end_time;
    if ($end<$start) return false;
    return $feed->get_value($feedid,$end) - $feed->get_value($feedid,$start);
}

function myheatpump2_convert_time($time,$timezone) {
    if (!is_numeric($time)) {
        $date = new DateTime();
        $date->setTimezone(new DateTimeZone($timezone));
        $date->modify($time); $date->modify('midnight');
        $time = $date->getTimestamp();
    }
    if (($time/1000000000)>100) $time *= 0.001;
    return $time;
}

function myheatpump2_process_aux($data, $interval) {
    $immersion_kwh = 0;
    if (isset($data["immersion_elec"]) && is_array($data["immersion_elec"])) {
        $power_to_kwh = 1.0 * $interval / 3600000.0;
        foreach ($data["immersion_elec"] as $elec) {
            if ($elec !== null && $elec >= 0 && $elec < 20000) $immersion_kwh += $elec * $power_to_kwh;
        }
    }
    return number_format($immersion_kwh,3,'.','')*1;
}

function myheatpump2_process_boiler($data, $interval) {
    $boiler_kwh = 0;
    if (isset($data["boiler_heat"]) && is_array($data["boiler_heat"])) {
        $power_to_kwh = 1.0 * $interval / 3600000.0;
        foreach ($data["boiler_heat"] as $heat) {
            if ($heat !== null && $heat >= 0 && $heat < 500000) $boiler_kwh += $heat * $power_to_kwh;
        }
    }
    return number_format($boiler_kwh,3,'.','')*1;
}

function myheatpump2_process_weighted_average_stats($data, $interval) {
    if (!isset($data["heatpump_elec"]) || $data["heatpump_elec"]==false) return false;
    if (!isset($data["heatpump_heat"]) || $data["heatpump_heat"]==false) return false;
    if (!isset($data["heatpump_flowT"]) || $data["heatpump_flowT"]==false) return false;
    if (!isset($data["heatpump_returnT"]) || $data["heatpump_returnT"]==false) return false;
    if (!isset($data["heatpump_outsideT"]) || $data["heatpump_outsideT"]==false) return false;

    $cooling_enable = (isset($data["heatpump_cooling"]) && $data["heatpump_cooling"] != false);
    $flowT_weighted_sum=0;$elec_weighted_sum=0;$heat_weighted_sum=0;
    $flowT_minus_outsideT_weighted_sum=0;$outsideT_weighted_sum=0;$dt_weighted_sum=0;
    $kwh_heat=0;$kwh_elec=0;$kwh_carnot_elec=0;
    $time_on=0;$time_total=0;$cycle_count=0;$kwh_elec_running=0;$kwh_heat_running=0;$cycle_state=0;
    $power_to_kwh = 1.0 * $interval / 3600000.0;
    $outsideT_available = isset($data["heatpump_outsideT"]) && is_array($data["heatpump_outsideT"]);

    foreach ($data["heatpump_elec"] as $z => $value) {
        $elec=$data["heatpump_elec"][$z];$heat=$data["heatpump_heat"][$z];
        $flowT=$data["heatpump_flowT"][$z];$returnT=$data["heatpump_returnT"][$z];$outsideT=null;
        $cool = ($cooling_enable && isset($data["heatpump_cooling"][$z])) ? $data["heatpump_cooling"][$z] : false;
        if ($outsideT_available && isset($data["heatpump_outsideT"][$z])) $outsideT=$data["heatpump_outsideT"][$z];
        if ($elec===null||$heat===null||$flowT===null||$returnT===null||$outsideT===null) continue;
        if ($cool) $heat=-1*$heat;
        if ($heat<0) continue;
        $dt=$flowT-$returnT;
        $ideal_carnot=0;
        if ($outsideT!==null) { $condensor=$flowT+2+273.15;$evaporator=$outsideT-6+273.15;$carnot_dt=$condensor-$evaporator; if($carnot_dt>0) $ideal_carnot=$condensor/$carnot_dt; }
        $cop=($elec>0&&$heat>0)?$heat/$elec:0;
        $flowT_weighted_sum+=$heat*$flowT*$power_to_kwh;
        $elec_weighted_sum+=$elec*$elec*$power_to_kwh;
        $heat_weighted_sum+=$heat*$heat*$power_to_kwh;
        $dt_weighted_sum+=$heat*$dt*$power_to_kwh;
        $outsideT_weighted_sum+=$heat*$outsideT*$power_to_kwh;
        $flowT_minus_outsideT_weighted_sum+=$heat*($flowT-$outsideT)*$power_to_kwh;
        if ($dt>1&&$heat>0&&$ideal_carnot>0) {
            if ($cycle_state==0) $cycle_count++;
            $cycle_state=1;
            $kwh_carnot_elec+=($heat/$ideal_carnot)*$power_to_kwh;
            $kwh_elec_running+=$elec*$power_to_kwh;$kwh_heat_running+=$heat*$power_to_kwh;
            $time_on+=$interval;
        } else { $cycle_state=0; }
        $kwh_heat+=$heat*$power_to_kwh;$kwh_elec+=$elec*$power_to_kwh;$time_total+=$interval;
    }

    $waft=($kwh_heat>0)?$flowT_weighted_sum/$kwh_heat:null;
    $waot=($kwh_heat>0)?$outsideT_weighted_sum/$kwh_heat:null;
    $wafmo=($kwh_heat>0)?$flowT_minus_outsideT_weighted_sum/$kwh_heat:null;
    $wadt=($kwh_heat>0)?$dt_weighted_sum/$kwh_heat:null;
    $waheat=($kwh_heat>0)?$heat_weighted_sum/$kwh_heat:null;
    $waelec=($kwh_elec>0)?$elec_weighted_sum/$kwh_elec:null;
    $cop=($kwh_elec>0)?$kwh_heat/$kwh_elec:null;
    $wa_prc_carnot=($kwh_elec_running>0&&$kwh_carnot_elec>0)?100*($kwh_heat_running/$kwh_elec_running)/($kwh_heat_running/$kwh_carnot_elec):0;

    return array(
        "flowT"=>$waft,"outsideT"=>$waot,"flowT_minus_outsideT"=>$wafmo,"flowT_minus_returnT"=>$wadt,
        "elec"=>$waelec,"heat"=>$waheat,"prc_carnot"=>$wa_prc_carnot,
        "kwh_elec"=>$kwh_elec,"kwh_heat"=>$kwh_heat,"cop"=>$cop,
        "kwh_heat_running"=>$kwh_heat_running,"kwh_elec_running"=>$kwh_elec_running,
        "kwh_carnot_elec"=>$kwh_carnot_elec,"time_on"=>$time_on,"time_total"=>$time_total,"cycle_count"=>$cycle_count
    );
}
