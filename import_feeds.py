"""
import_feeds.py
--------------
Downloads heat pump feed data from emoncms.org and imports it into the
local Docker emoncms instance by writing PHPFina binary files directly
into the mounted data volume and registering them in the MySQL database.

Prerequisites:
  pip install requests
  Docker Desktop must be running with the emoncms container up.
  Register an account at http://localhost:8081 first (first user = ID 1).

Usage:
  python import_feeds.py
"""

import sys
import requests
import struct
import math
import os
import subprocess
import time

# Force UTF-8 output on Windows (avoids cp1252 encoding errors)
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

# ── Remote (emoncms.org) ─────────────────────────────────────────────────────
REMOTE_URL      = "https://emoncms.org"
REMOTE_APIKEY   = "6fbd393e9054b1f5f425a122e001d9cf"

# ── Local Docker instance ─────────────────────────────────────────────────────
LOCAL_URL       = "http://localhost:8081"
DATA_DIR        = r"C:\Users\micro\Git Repository\emoncms-myheatpump2\data"
PHPFINA_DIR     = os.path.join(DATA_DIR, "phpfina")
CONTAINER_NAME  = "emoncms-myheatpump2-emoncms-1"   # docker-compose project name
DB_USER         = "emoncms"
DB_PASS         = "emoncms"
DB_NAME         = "emoncms"
LOCAL_USER_ID   = 1     # first registered user on the local instance

# ── Download resolution ───────────────────────────────────────────────────────
INTERVAL = 10           # seconds — matches emoncms.org native storage resolution

# ── Feeds to import ───────────────────────────────────────────────────────────
# remote_id  = feed ID on emoncms.org
# name       = feed name in the local instance (must match myheatpump2 config)
FEEDS = [
    {"remote_id": 526601, "name": "heatpump_elec",     "tag": "heatpump", "unit": "W"},
    {"remote_id": 526602, "name": "heatpump_elec_kwh", "tag": "heatpump", "unit": "kWh"},
    {"remote_id": 526603, "name": "heatpump_heat",     "tag": "heatpump", "unit": "W"},
    {"remote_id": 526604, "name": "heatpump_heat_kwh", "tag": "heatpump", "unit": "kWh"},
    {"remote_id": 526605, "name": "heatpump_flowT",    "tag": "heatpump", "unit": "degC"},
    {"remote_id": 526606, "name": "heatpump_returnT",  "tag": "heatpump", "unit": "degC"},
    {"remote_id": 526607, "name": "heatpump_flowrate", "tag": "heatpump", "unit": "l/m"},
    {"remote_id": 532233, "name": "heatpump_roomT",    "tag": "heatpump", "unit": "degC"},
    {"remote_id": 532234, "name": "heatpump_dhw",      "tag": "heatpump", "unit": ""},
    {"remote_id": 526529, "name": "heatpump_outsideT", "tag": "heatpump", "unit": "degC"},
]

# ── Helpers ───────────────────────────────────────────────────────────────────

def run_sql(sql):
    """Run a SQL statement inside the Docker container."""
    result = subprocess.run(
        ["docker", "exec", CONTAINER_NAME,
         "mysql", f"-u{DB_USER}", f"-p{DB_PASS}", DB_NAME, "-e", sql],
        capture_output=True, text=True
    )
    if result.returncode != 0:
        print(f"  SQL error: {result.stderr.strip()}")
    return result.stdout.strip()

def get_remote_meta(feed_id):
    r = requests.get(f"{REMOTE_URL}/feed/getmeta.json",
                     params={"id": feed_id, "apikey": REMOTE_APIKEY}, timeout=15)
    r.raise_for_status()
    return r.json()

def download_feed(feed_id, start_time, end_time, interval):
    """Download feed data in 30-day chunks. Returns list of [ts_ms, value]."""
    print(f"    Downloading feed {feed_id} ...", end="", flush=True)
    all_data = []
    # Keep each API call under ~50,000 data points to stay within emoncms.org limits.
    # At 10s interval: max chunk = 50000 * 10 = 500000s ≈ 5.8 days
    # At 60s interval: max chunk = 50000 * 60 = 3000000s ≈ 34 days (capped at 30)
    chunk = min(30 * 86400, 50000 * interval)
    t = start_time

    while t < end_time:
        t_end = min(t + chunk, end_time)
        try:
            r = requests.get(
                f"{REMOTE_URL}/feed/data.json",
                params={
                    "id":       feed_id,
                    "start":    t * 1000,
                    "end":      t_end * 1000,
                    "interval": interval,
                    "average":  1,
                    "apikey":   REMOTE_APIKEY,
                },
                timeout=30,
            )
            r.raise_for_status()
            chunk_data = r.json()
            if isinstance(chunk_data, list):
                all_data.extend(chunk_data)
        except Exception as e:
            print(f"\n    Warning: chunk {t}–{t_end} failed: {e}")
        t = t_end
        print(".", end="", flush=True)
        time.sleep(0.15)        # polite delay

    print(f" {len(all_data):,} points")
    return all_data

def write_phpfina(local_id, data, start_time, interval):
    """Write .meta and .dat files for a PHPFina feed."""
    os.makedirs(PHPFINA_DIR, exist_ok=True)
    meta_path = os.path.join(PHPFINA_DIR, f"{local_id}.meta")
    dat_path  = os.path.join(PHPFINA_DIR, f"{local_id}.dat")

    if not data:
        print("    No data — skipping file write")
        return 0, None

    last_ts = int(data[-1][0] / 1000)
    n_slots = int((last_ts - start_time) / interval) + 1
    values  = [float("nan")] * n_slots

    for point in data:
        ts  = int(point[0] / 1000)
        val = point[1]
        idx = int(round((ts - start_time) / interval))
        if 0 <= idx < n_slots:
            values[idx] = float(val) if val is not None else float("nan")

    # Meta: interval (uint32 LE), start_time (uint32 LE)
    with open(meta_path, "wb") as f:
        f.write(struct.pack("<II", interval, start_time))

    # Data: array of float32 LE (NaN = missing)
    with open(dat_path, "wb") as f:
        for v in values:
            f.write(struct.pack("<f", v))

    last_value = next((p[1] for p in reversed(data) if p[1] is not None), 0)
    print(f"    Written {n_slots:,} slots → {dat_path}")
    return n_slots, last_value

def register_feed(local_id, name, tag, unit, n_slots, end_time, last_value):
    """Insert/update the feed record in the emoncms MySQL database."""
    size = n_slots * 4
    last_value = last_value or 0
    # Escape single quotes in unit string
    unit_safe = str(unit).replace("'", "\\'")
    name_safe = name.replace("'", "\\'")
    tag_safe  = tag.replace("'", "\\'")

    sql = (
        f"INSERT INTO feeds (id, userid, name, datatype, tag, public, size, engine, "
        f"processList, unit, `time`, value) VALUES ("
        f"{local_id}, {LOCAL_USER_ID}, '{name_safe}', 1, '{tag_safe}', 0, {size}, 5, "
        f"'', '{unit_safe}', {end_time}, {last_value}) "
        f"ON DUPLICATE KEY UPDATE size={size}, `time`={end_time}, value={last_value};"
    )
    run_sql(sql)
    print(f"    Registered feed ID {local_id} → '{name}'")

# ── Preflight checks ──────────────────────────────────────────────────────────

def check_container():
    result = subprocess.run(
        ["docker", "inspect", "--format", "{{.State.Running}}", CONTAINER_NAME],
        capture_output=True, text=True
    )
    if "true" not in result.stdout:
        print(f"ERROR: Container '{CONTAINER_NAME}' is not running.")
        print("Start it with: docker-compose -f docker-compose.yml up -d")
        sys.exit(1)
    print(f"✓ Container '{CONTAINER_NAME}' is running")

def check_db():
    out = run_sql("SHOW TABLES LIKE 'feeds';")
    if "feeds" not in out:
        print("ERROR: 'feeds' table not found. Has emoncms initialised its database?")
        print("Visit http://localhost:8081 and complete setup first.")
        sys.exit(1)
    print("✓ Database looks healthy")

def check_user():
    out = run_sql(f"SELECT id FROM users WHERE id={LOCAL_USER_ID} LIMIT 1;")
    if str(LOCAL_USER_ID) not in out:
        print(f"ERROR: No user with ID={LOCAL_USER_ID} found in the local database.")
        print("Register an account at http://localhost:8081 first, then re-run this script.")
        sys.exit(1)
    print(f"✓ Local user ID {LOCAL_USER_ID} exists")

# ── Main ──────────────────────────────────────────────────────────────────────

def main():
    print("=" * 60)
    print("  emoncms.org -> local Docker import")
    print("=" * 60)

    check_container()
    check_db()
    check_user()

    os.makedirs(PHPFINA_DIR, exist_ok=True)
    print(f"✓ PHPFina directory: {PHPFINA_DIR}\n")

    for i, feed in enumerate(FEEDS):
        local_id   = i + 1          # assign sequential local IDs 1–N
        remote_id  = feed["remote_id"]
        name       = feed["name"]
        tag        = feed["tag"]
        unit       = feed["unit"]

        print(f"[{i+1}/{len(FEEDS)}] {name} (remote ID {remote_id})")

        # Get date range from remote
        meta = get_remote_meta(remote_id)
        start_time = int(meta.get("start_time", 0))
        end_time   = int(meta.get("end_time",   0))

        if not start_time or not end_time:
            print("    No data available — skipping")
            continue

        from datetime import datetime
        print(f"    Range: {datetime.utcfromtimestamp(start_time).strftime('%d %b %Y')} -> "
              f"{datetime.utcfromtimestamp(end_time).strftime('%d %b %Y')}")

        # Download
        data = download_feed(remote_id, start_time, end_time, INTERVAL)
        if not data:
            print("    Empty response — skipping")
            continue

        # Write PHPFina files
        n_slots, last_value = write_phpfina(local_id, data, start_time, INTERVAL)

        # Register in database
        register_feed(local_id, name, tag, unit, n_slots, end_time, last_value)
        print()

    # Print the local feed ID mapping so Kevin can configure the app
    print("=" * 60)
    print("  Import complete! Local feed IDs:")
    print("=" * 60)
    for i, feed in enumerate(FEEDS):
        print(f"  {i+1:2d}  {feed['name']}")
    print()
    print("Configure 'My Heatpump 2' at http://localhost:8081")
    print("Use the feed IDs above when prompted in the app config.")

if __name__ == "__main__":
    main()
