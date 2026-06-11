<?php

class MyHeatPump2 {

    private $mysqli;
    private $redis;
    private $feed;
    private $appconfig;
    private $schema;
    private $user_timezone;

    function __construct($mysqli,$redis,$feed,$appconfig,$user_timezone = 'Europe/London') {
        $this->mysqli = $mysqli;
        $this->redis = $redis;
        $this->feed = $feed;
        $this->appconfig = $appconfig;
        $this->user_timezone = $user_timezone;

        $schema = array();
        require "Modules/app/apps/OpenEnergyMonitor/myheatpump2/myheatpump2_schema.php";
        $schema['myheatpump_daily_stats'] = $this->populate_codes($schema['myheatpump_daily_stats']);
        $this->schema = $schema;
    }

    public function get_daily_range($id) {
        $id = (int) $id;
        $result = $this->mysqli->query("SELECT MIN(`timestamp`) AS `start`, MAX(`timestamp`) AS `end` FROM myheatpump_daily_stats WHERE `id`='$id'");
        $row = $result->fetch_object();
        $days = ($row->end - $row->start) / 86400;
        return array("start"=>$row->start*1, "end"=>$row->end*1, "days"=>$days);
    }

    public function get_daily($id, $start, $end) {
        $id = (int) $id;
        $start = (int) $start;
        $end = (int) $end;
        $result = $this->mysqli->query("SELECT * FROM myheatpump_daily_stats WHERE `id`='$id' AND `timestamp`>='$start' AND `timestamp`<='$end' ORDER BY `timestamp` ASC");
        $data = array();
        while ($row = $result->fetch_assoc()) {
            $data[] = $row;
        }
        return $this->format_csv($data);
    }

    public function format_csv($data) {
        $out = "";
        $fields = array();
        if (count($data)>0) {
            $fields = array_keys($data[0]);
        }
        $out .= implode(",",$fields)."\n";
        foreach ($data as $row) {
            $values = array();
            foreach ($fields as $field) {
                $values[] = $row[$field];
            }
            $out .= implode(",",$values)."\n";
        }
        return $out;
    }

    public function process_lock($id) {
        $id = (int) $id;
        if (!$this->redis) return true;
        $lock_key = "myheatpump2_process_lock_$id";
        $lock = $this->redis->get($lock_key);
        if ($lock) return false;
        $this->redis->set($lock_key,1);
        $this->redis->expire($lock_key,60);
        return true;
    }

    public function process_unlock($id) {
        $id = (int) $id;
        if (!$this->redis) return;
        $lock_key = "myheatpump2_process_lock_$id";
        $this->redis->del($lock_key);
    }

    public function get_stats($id, $start, $end) {
        $id = (int) $id;
        $app = $this->appconfig->get_app_by_id($id);
        $start = (int) $start;
        $end = (int) $end;
        $starting_power = 100;
        if (isset($app->config->starting_power)) {
            $starting_power = (int) $app->config->starting_power;
            if ($starting_power<0) $starting_power = 0;
        }
        return get_heatpump2_stats($this->feed,$app,$start,$end,$starting_power);
    }

    public function process_daily($id, $timeout = 3) {
        $id = (int) $id;
        $timeout = (int) $timeout;
        $app = $this->appconfig->get_app_by_id($id);

        if (!$this->process_lock($id)) {}

        $result = $this->get_data_period($id);
        if ($result['start']===false || $result['end']===false) {
            $this->process_unlock($id);
            return array("success"=>false, "message"=>"No data available");
        }

        $start_time = 0;
        $last = $this->mysqli->query("SELECT `timestamp` FROM myheatpump_daily_stats WHERE `id`='$id' ORDER BY `timestamp` DESC LIMIT 1");
        if ($row = $last->fetch_object()) {
            $start_time = $row->timestamp;
        }

        if ($start_time==0) {
            $start_time = $result['start'];
        }
        $end_time = $result['end'];

        $date = new DateTime();
        $date->setTimezone(new DateTimeZone($this->user_timezone));

        $date->setTimestamp($end_time);
        $date->modify("midnight");
        $date->modify("+1 day");
        $end = $date->getTimestamp();

        $date->setTimestamp($start_time);
        $date->modify("midnight");
        $start = $date->getTimestamp();

        $elapsed = $end - $start;
        $days = $elapsed / 86400;

        $starting_power = 100;
        if (isset($app->config->starting_power)) {
            $starting_power = (int) $app->config->starting_power;
            if ($starting_power<0) $starting_power = 0;
        }

        $timer_start = microtime(true);
        $days_processed = 0;

        $time = $start;
        while ($time<$end) {
            $stats = get_heatpump2_stats($this->feed,$app,$time,$time+(3600*24),$starting_power,$this->user_timezone);
            $row = $this->format_flat_keys($stats);
            $this->save_day($app->id, $row);
            $days_processed++;
            $date->modify("+1 day");
            $time = $date->getTimestamp();
            if (microtime(true)-$timer_start>=$timeout) {
                break;
            }
        }

        $days_left = $days - $days_processed;
        $this->process_unlock($id);

        return array(
            "success"=>true,
            "days"=>round($days),
            "days_processed"=>$days_processed,
            "days_left"=>round($days_left),
            "processing_time"=>number_format(microtime(true)-$timer_start,3)*1
        );
    }

    public function format_flat_keys($stats) {
        $categories = ["combined","running","space","water","cooling"];
        $row = array();
        $row['timestamp'] = $stats['start'];

        foreach ($categories as $category) {
            foreach ($stats['stats'][$category] as $key=>$value) {
                $row[$category."_".$key] = $value;
            }
        }

        $row["combined_cooling_kwh"] = $stats['stats']["combined"]['cooling_kwh'];
        $row["combined_starts"] = $stats['stats']["combined"]['starts'];
        $row["combined_starts_per_hour"] = $stats['stats']["combined"]['starts_per_hour'];

        foreach ($stats['stats']['from_energy_feeds'] as $key=>$value) {
            $row["from_energy_feeds_".$key] = $value;
        }

        foreach ($stats['quality'] as $key=>$value) {
            $row["quality_".$key] = $value;
        }

        foreach ($stats['errors'] as $key=>$value) {
            $row["error_".$key] = $value;
        }

        $row["immersion_kwh"] = $stats['immersion_kwh'];
        $row["boiler_kwh"] = $stats['boiler_kwh'];

        if ($stats['stats']['weighted']!=false) {
            $row["weighted_flowT"] = $stats['stats']['weighted']['flowT'];
            $row["weighted_outsideT"] = $stats['stats']['weighted']['outsideT'];
            $row["weighted_flowT_minus_outsideT"] = $stats['stats']['weighted']['flowT_minus_outsideT'];
            $row["weighted_flowT_minus_returnT"] = $stats['stats']['weighted']['flowT_minus_returnT'];
            $row["weighted_elec"] = $stats['stats']['weighted']['elec'];
            $row["weighted_heat"] = $stats['stats']['weighted']['heat'];
            $row["weighted_prc_carnot"] = $stats['stats']['weighted']['prc_carnot'];
            $row["weighted_kwh_elec"] = $stats['stats']['weighted']['kwh_elec'];
            $row["weighted_kwh_heat"] = $stats['stats']['weighted']['kwh_heat'];
            $row["weighted_kwh_heat_running"] = $stats['stats']['weighted']['kwh_heat_running'];
            $row["weighted_kwh_elec_running"] = $stats['stats']['weighted']['kwh_elec_running'];
            $row["weighted_kwh_carnot_elec"] = $stats['stats']['weighted']['kwh_carnot_elec'];
            $row["weighted_time_on"] = $stats['stats']['weighted']['time_on'];
            $row["weighted_time_total"] = $stats['stats']['weighted']['time_total'];
            $row["weighted_cycle_count"] = $stats['stats']['weighted']['cycle_count'];
        }

        return $row;
    }

    public function get_data_period($id) {
        $app = $this->appconfig->get_app_by_id($id);
        $result = array("start"=>0, "end"=>0);

        if (isset($app->config->heatpump_elec) && $this->feed->exist($app->config->heatpump_elec)) {
            $meta = $this->feed->get_meta($app->config->heatpump_elec);
            $result['start'] = $meta->start_time;
            $result['end'] = $meta->end_time;
        }

        if (isset($app->config->heatpump_heat) && $this->feed->exist($app->config->heatpump_heat)) {
            $meta = $this->feed->get_meta($app->config->heatpump_heat);
            if ($meta->start_time>$result['start']) $result['start'] = $meta->start_time;
            if ($meta->end_time<$result['end']) $result['end'] = $meta->end_time;
        }

        if (isset($app->config->start_date) && $app->config->start_date !== null && $app->config->start_date>$result['start']) {
            if (is_numeric($app->config->start_date)) {
                $result['start'] = $app->config->start_date*1;
            }
        }

        if ($result['start']==0) $result['start'] = false;
        if ($result['end']==0) $result['end'] = false;

        return $result;
    }

    public function save_day($id, $row) {
        $id = (int) $id;
        $timestamp = (int) $row['timestamp'];
        $row['id'] = $id;
        $this->mysqli->query("DELETE FROM myheatpump_daily_stats WHERE `id`='$id' AND `timestamp`='$timestamp'");
        $this->save_stats_table('myheatpump_daily_stats', $row);
        return array("success" => true, "message" => "Saved");
    }

    public function save_stats_table($table_name, $stats) {
        $fields = array();
        $qmarks = array();
        $codes = array();
        $values = array();
        foreach ($this->schema[$table_name] as $field => $field_schema) {
            if (isset($stats[$field])) {
                $fields[] = $field;
                $qmarks[] = '?';
                $codes[] = $field_schema['code'];
                $values[] = $stats[$field];
            }
        }
        $fields = implode(',',$fields);
        $qmarks = implode(',',$qmarks);
        $codes = implode('',$codes);

        $stmt = $this->mysqli->prepare("INSERT INTO $table_name ($fields) VALUES ($qmarks)");
        $stmt->bind_param($codes, ...$values);
        $stmt->execute();
        $stmt->close();
    }

    public function populate_codes($schema) {
        foreach ($schema as $key=>$value) {
            if (strpos($schema[$key]['type'],'varchar')!==false) $schema[$key]['code'] = 's';
            else if (strpos($schema[$key]['type'],'text')!==false) $schema[$key]['code'] = 's';
            else if (strpos($schema[$key]['type'],'int')!==false) $schema[$key]['code'] = 'i';
            else if (strpos($schema[$key]['type'],'float')!==false) $schema[$key]['code'] = 'd';
            else if (strpos($schema[$key]['type'],'bool')!==false) $schema[$key]['code'] = 'b';
        }
        return $schema;
    }

    public function process_from_daily($id, $start = false, $end = false) {
        $id = (int) $id;

        if ($start==false && $end==false) {
            $where = "WHERE id = $id";
        } else {
            $start = (int) $start;
            $end = (int) $end;
            $where = "WHERE timestamp >= $start AND timestamp < $end AND id = $id";
        }

        $rows = array();
        $result = $this->mysqli->query("SELECT * FROM myheatpump_daily_stats $where");
        while ($row = $result->fetch_object()) {
            $rows[] = $row;
        }

        return $this->process($rows,$id,$start);
    }

    public function process($rows,$id,$start) {
        $categories = array('combined','running','space','water','cooling');
        $weight_by_heat = true;

        $totals = array();
        $total_fields = array('elec_kwh','heat_kwh','data_length');
        foreach ($categories as $category) {
            foreach ($total_fields as $field) {
                $totals[$category][$field] = 0;
            }
        }

        $sum = array();
        $sum_length = array();
        $sum_heat_kwh = array();
        $sum_fields = array('elec_mean','heat_mean','flowT_mean','returnT_mean','outsideT_mean','roomT_mean','prc_carnot');
        foreach ($categories as $category) {
            foreach ($sum_fields as $field) {
                $sum[$category][$field] = 0;
                $sum_length[$category][$field] = 0;
                $sum_heat_kwh[$category][$field] = 0;
            }
        }

        $totals['combined']['cooling_kwh'] = 0;
        $totals['combined']['starts'] = 0;
        $totals['from_energy_feeds'] = array('elec_kwh'=>0,'heat_kwh'=>0);
        $totals['agile_cost'] = 0;
        $totals['cosy_cost'] = 0;
        $totals['go_cost'] = 0;
        $totals['eon_next_pumped_v2_cost'] = 0;
        $totals['error_air'] = 0;
        $totals['error_air_kwh'] = 0;
        $totals['immersion_kwh'] = 0;
        $totals['boiler_kwh'] = 0;

        $quality_fields = array('elec','heat','flowT','returnT','outsideT','roomT');
        $quality_totals = array();
        foreach ($quality_fields as $field) {
            $quality_totals[$field] = 0;
        }

        $days = 0;

        foreach ($rows as $row) {
            foreach ($categories as $category) {
                foreach ($total_fields as $field) {
                    $totals[$category][$field] += $row->{$category."_".$field};
                }
                foreach ($sum_fields as $field) {
                    if ($row->{$category."_".$field} != null) {
                        if ($weight_by_heat) {
                            $sum[$category][$field] += $row->{$category."_".$field} * $row->{$category."_heat_kwh"};
                        } else {
                            $sum[$category][$field] += $row->{$category."_".$field} * $row->{$category."_data_length"};
                        }
                        $sum_length[$category][$field] += $row->{$category."_data_length"};
                        $sum_heat_kwh[$category][$field] += $row->{$category."_heat_kwh"};
                    }
                }
            }

            foreach ($quality_fields as $field) {
                $quality_totals[$field] += $row->{"quality_".$field};
            }

            $totals['combined']['starts'] += $row->combined_starts*1;
            $totals['combined']['cooling_kwh'] += $row->combined_cooling_kwh;
            $totals['from_energy_feeds']['elec_kwh'] += $row->from_energy_feeds_elec_kwh;
            $totals['from_energy_feeds']['heat_kwh'] += $row->from_energy_feeds_heat_kwh;

            $agile_cost = $row->unit_rate_agile * 0.01 * $totals['from_energy_feeds']['elec_kwh'];
            $totals['agile_cost'] += $agile_cost;

            $cosy_cost = $row->unit_rate_cosy * 0.01 * $totals['from_energy_feeds']['elec_kwh'];
            $totals['cosy_cost'] += $cosy_cost;

            $go_cost = $row->unit_rate_go * 0.01 * $totals['from_energy_feeds']['elec_kwh'];
            $totals['go_cost'] += $go_cost;

            $totals['error_air'] += $row->error_air;
            $totals['error_air_kwh'] += $row->error_air_kwh;
            $totals['immersion_kwh'] += $row->immersion_kwh;
            $totals['boiler_kwh'] += $row->boiler_kwh;
            $days++;
        }

        if ($days == 0) return false;

        $mean = array();
        foreach ($categories as $category) {
            foreach ($sum_fields as $field) {
                $mean[$category][$field] = null;
                if ($weight_by_heat) {
                    if ($sum_heat_kwh[$category][$field] > 0) {
                        $mean[$category][$field] = $sum[$category][$field] / $sum_heat_kwh[$category][$field];
                    }
                } else {
                    if ($sum_length[$category][$field] > 0) {
                        $mean[$category][$field] = $sum[$category][$field] / $sum_length[$category][$field];
                    }
                }
            }
        }

        $quality = array();
        foreach ($quality_fields as $field) {
            $quality[$field] = 0;
            if ($days > 0) {
                $quality[$field] = $quality_totals[$field] / $days;
            }
        }

        $stats = array('id' => $id, 'timestamp' => $start);

        foreach ($categories as $category) {
            $stats[$category.'_elec_kwh'] = $totals[$category]['elec_kwh'];
            $stats[$category.'_heat_kwh'] = $totals[$category]['heat_kwh'];
            if ($totals[$category]['elec_kwh'] > 0) {
                $stats[$category.'_cop'] = $totals[$category]['heat_kwh'] / $totals[$category]['elec_kwh'];
            } else {
                $stats[$category.'_cop'] = null;
            }
            $stats[$category.'_data_length'] = $totals[$category]['data_length'];
            $stats[$category.'_elec_mean'] = $mean[$category]['elec_mean'];
            $stats[$category.'_heat_mean'] = $mean[$category]['heat_mean'];
            $stats[$category.'_flowT_mean'] = $mean[$category]['flowT_mean'];
            $stats[$category.'_returnT_mean'] = $mean[$category]['returnT_mean'];
            $stats[$category.'_outsideT_mean'] = $mean[$category]['outsideT_mean'];
            $stats[$category.'_roomT_mean'] = $mean[$category]['roomT_mean'];
            $stats[$category.'_prc_carnot'] = $mean[$category]['prc_carnot'];
        }

        $stats['combined_cooling_kwh'] = $totals['combined']['cooling_kwh'];
        $stats['combined_starts'] = $totals['combined']['starts'];
        if ($totals['combined']['data_length']>0) {
            $stats['combined_starts_per_hour'] = $totals['combined']['starts'] / ($totals['combined']['data_length'] / 3600.0);
        } else {
            $stats['combined_starts_per_hour'] = 0;
        }
        $stats['from_energy_feeds_elec_kwh'] = $totals['from_energy_feeds']['elec_kwh'];
        $stats['from_energy_feeds_heat_kwh'] = $totals['from_energy_feeds']['heat_kwh'];
        $stats['from_energy_feeds_cop'] = 0;
        if ($totals['from_energy_feeds']['elec_kwh'] > 0) {
            $stats['from_energy_feeds_cop'] = $totals['from_energy_feeds']['heat_kwh'] / $totals['from_energy_feeds']['elec_kwh'];
        }

        foreach ($quality_fields as $field) {
            $stats['quality_'.$field] = $quality[$field];
        }

        $stats['error_air'] = $totals['error_air'];
        $stats['error_air_kwh'] = $totals['error_air_kwh'];
        $stats['immersion_kwh'] = $totals['immersion_kwh'];
        $stats['boiler_kwh'] = $totals['boiler_kwh'];

        $stats['unit_rate_agile'] = null;
        $stats['unit_rate_cosy'] = null;
        $stats['unit_rate_go'] = null;
        $stats['unit_rate_eon_next_pumped_v2'] = null;

        if ($totals['from_energy_feeds']['elec_kwh'] > 0) {
            $stats['unit_rate_agile'] = round(100*$totals['agile_cost'] / $totals['from_energy_feeds']['elec_kwh'],1);
            $stats['unit_rate_cosy'] = round(100*$totals['cosy_cost'] / $totals['from_energy_feeds']['elec_kwh'],1);
            $stats['unit_rate_go'] = round(100*$totals['go_cost'] / $totals['from_energy_feeds']['elec_kwh'],1);
        }

        if ($stats['unit_rate_agile'] === 0) $stats['unit_rate_agile'] = null;
        if ($stats['unit_rate_cosy'] === 0) $stats['unit_rate_cosy'] = null;
        if ($stats['unit_rate_go'] === 0) $stats['unit_rate_go'] = null;

        $weighted_flowT_sum = 0; $weighted_outsideT_sum = 0;
        $weighted_flowT_minus_outsideT_sum = 0; $weighted_flowT_minus_returnT_sum = 0;
        $weighted_elec_sum = 0; $weighted_heat_sum = 0;
        $total_kwh_elec = 0; $total_kwh_heat = 0;
        $total_kwh_heat_running = 0; $total_kwh_elec_running = 0;
        $total_kwh_carnot_elec = 0; $total_time_on = 0;
        $total_time_total = 0; $total_cycle_count = 0;

        foreach ($rows as $row) {
            $kwh_elec = $row->weighted_kwh_elec;
            $kwh_heat = $row->weighted_kwh_heat;
            $weighted_flowT_sum += $row->weighted_flowT * $kwh_heat;
            $weighted_outsideT_sum += $row->weighted_outsideT * $kwh_heat;
            $weighted_flowT_minus_outsideT_sum += ($row->weighted_flowT_minus_outsideT) * $kwh_heat;
            $weighted_flowT_minus_returnT_sum += ($row->weighted_flowT_minus_returnT) * $kwh_heat;
            $weighted_elec_sum += $row->weighted_elec * $kwh_elec;
            $weighted_heat_sum += $row->weighted_heat * $kwh_heat;
            $total_kwh_elec += $kwh_elec;
            $total_kwh_heat += $kwh_heat;
            $total_kwh_heat_running += $row->weighted_kwh_heat_running;
            $total_kwh_elec_running += $row->weighted_kwh_elec_running;
            $total_kwh_carnot_elec += $row->weighted_kwh_carnot_elec;
            $total_time_on += $row->weighted_time_on;
            $total_time_total += $row->weighted_time_total;
            $total_cycle_count += $row->weighted_cycle_count;
        }

        $stats['weighted_flowT'] = null; $stats['weighted_outsideT'] = null;
        $stats['weighted_flowT_minus_outsideT'] = null; $stats['weighted_flowT_minus_returnT'] = null;
        $stats['weighted_elec'] = null; $stats['weighted_heat'] = null;

        if ($total_kwh_heat > 0) {
            $stats['weighted_flowT'] = $weighted_flowT_sum / $total_kwh_heat;
            $stats['weighted_outsideT'] = $weighted_outsideT_sum / $total_kwh_heat;
            $stats['weighted_flowT_minus_outsideT'] = $weighted_flowT_minus_outsideT_sum / $total_kwh_heat;
            $stats['weighted_flowT_minus_returnT'] = $weighted_flowT_minus_returnT_sum / $total_kwh_heat;
            $stats['weighted_heat'] = $weighted_heat_sum / $total_kwh_heat;
        }
        if ($total_kwh_elec > 0) {
            $stats['weighted_elec'] = $weighted_elec_sum / $total_kwh_elec;
        }

        $stats['weighted_prc_carnot'] = 0;
        if ($total_kwh_elec_running > 0 && $total_kwh_carnot_elec > 0) {
            $stats['weighted_prc_carnot'] = 100 * ($total_kwh_heat_running / $total_kwh_elec_running) / ($total_kwh_heat_running / $total_kwh_carnot_elec);
        }

        $stats['weighted_kwh_elec'] = $total_kwh_elec;
        $stats['weighted_kwh_heat'] = $total_kwh_heat;
        $stats['weighted_kwh_heat_running'] = $total_kwh_heat_running;
        $stats['weighted_kwh_elec_running'] = $total_kwh_elec_running;
        $stats['weighted_kwh_carnot_elec'] = $total_kwh_carnot_elec;
        $stats['weighted_time_on'] = $total_time_on;
        $stats['weighted_time_total'] = $total_time_total;
        $stats['weighted_cycle_count'] = $total_cycle_count;

        return $stats;
    }

    public function get_weightedaverages($id, $start, $end) {
        $id = (int) $id;
        $start = (int) $start;
        $end = (int) $end;
        $app = $this->appconfig->get_app_by_id($id);
        return myheatpump2_process_weighted_averages($this->feed,$app,$start,$end);
    }
}
