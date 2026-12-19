#!/usr/bin/env python3
"""Small SSH metrics service with an intentionally explicit plugin boundary."""
from __future__ import annotations
import argparse, json, re, subprocess, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).parent
SSH_TIMEOUT = 10
state = {"profile": None, "connected": False, "error": None, "metrics": None, "cpu_sample": None}
lock = threading.Lock()

# Commands contain no user data and only read proc/sysfs plus standard utilities.
COMMAND = r'''printf '===cpu===\n'; awk '/^cpu / {print $2,$3,$4,$5,$6,$7,$8,$9}' /proc/stat
printf '===memory===\n'; awk '/^(MemTotal|MemAvailable|MemFree):/ {print $1,$2}' /proc/meminfo
printf '===disk===\n'; df -P -x tmpfs -x devtmpfs 2>/dev/null | tail -n +2
printf '===processes===\n'; ps -eo pid,user,pcpu,pmem,comm --sort=-pcpu 2>/dev/null | head -n 11
printf '===network===\n'; (ip -o -4 addr show 2>/dev/null || true); (cat /proc/net/dev 2>/dev/null || true)'''

def validate_profile(data):
    host = str(data.get("host", "")).strip()
    user = str(data.get("user", "")).strip()
    port = data.get("port", 22)
    if not re.fullmatch(r"[A-Za-z0-9._:-]{1,253}", host) or host.startswith("-"):
        raise ValueError("host must be a hostname, address, or SSH config alias")
    if user and not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", user):
        raise ValueError("invalid user")
    try: port = int(port)
    except (ValueError, TypeError): raise ValueError("port must be an integer")
    if not 1 <= port <= 65535: raise ValueError("port out of range")
    return {"host": host, "user": user, "port": port}

def _cpu_sample(values):
    """Parse /proc/stat counters and calculate usage against a later sample."""
    if not values:
        return {"raw": "", "usage_percent": None}
    try:
        counters = [int(value) for value in values[0].split()]
    except ValueError:
        return {"raw": values[0], "usage_percent": None}
    if len(counters) < 4:
        return {"raw": values[0], "usage_percent": None}
    total = sum(counters)
    idle = counters[3] + (counters[4] if len(counters) > 4 else 0)
    return {"raw": values[0], "total": total, "idle": idle, "usage_percent": None}


def parse_output(raw, previous_cpu=None):
    sections, current = {}, None
    for line in raw.splitlines():
        if line.startswith("===") and line.endswith("==="):
            current = line.strip("="); sections[current] = []
        elif current: sections[current].append(line)
    cpu = _cpu_sample(sections.get("cpu", []))
    if previous_cpu and "total" in previous_cpu and "total" in cpu:
        total_delta = cpu["total"] - previous_cpu["total"]
        idle_delta = cpu["idle"] - previous_cpu["idle"]
        if total_delta > 0:
            cpu["usage_percent"] = round(max(0, min(100, (1 - idle_delta / total_delta) * 100)), 1)
    memory = {}
    for line in sections.get("memory", []):
        p = line.split()
        if len(p) >= 2:
            try: memory[p[0].rstrip(":")] = int(p[1]) * 1024
            except ValueError: pass
    disks = []
    for line in sections.get("disk", []):
        p = line.split()
        if len(p) >= 6 and p[0] != "Filesystem":
            disks.append({"filesystem": p[0], "size": p[1], "used": p[2], "available": p[3], "percent": p[4], "mount": " ".join(p[5:])})
    processes = []
    for line in sections.get("processes", [])[1:]:
        p = line.split(None, 4)
        if len(p) == 5: processes.append({"pid": p[0], "user": p[1], "cpu": p[2], "memory": p[3], "command": p[4]})
    interfaces = {}
    for line in sections.get("network", []):
        address = re.match(r"^\d+:\s+(\S+)\s+inet\s+(\S+)", line)
        traffic = re.match(r"^\s*([^:]+):\s+(.+)$", line)
        if address:
            interfaces.setdefault(address.group(1), {})["address"] = address.group(2)
        elif traffic:
            name = traffic.group(1).strip()
            fields = traffic.group(2).split()
            if len(fields) >= 9:
                item = interfaces.setdefault(name, {})
                item.update(name=name, rx_bytes=int(fields[0]), tx_bytes=int(fields[8]))
    network = []
    for name, item in interfaces.items():
        item.setdefault("name", name); item.setdefault("address", ""); item.setdefault("rx_bytes", 0); item.setdefault("tx_bytes", 0)
        network.append(item)
    return {"cpu": cpu, "memory": memory, "disks": disks, "processes": processes, "network": network}

def refresh(profile):
    target = f'{profile["user"]}@{profile["host"]}' if profile["user"] else profile["host"]
    args = ["ssh", "-o", "BatchMode=yes", "-o", f"ConnectTimeout={SSH_TIMEOUT}", "-p", str(profile["port"]), target, COMMAND]
    with lock:
        previous_cpu = state.get("cpu_sample")
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=SSH_TIMEOUT + 2, check=False)
    except subprocess.TimeoutExpired:
        return False, "SSH request timed out", None
    if result.returncode:
        msg = result.stderr.strip() or "SSH connection failed"
        if "permission denied" in msg.lower(): msg = "SSH permission denied"
        return False, msg, None
    metrics = parse_output(result.stdout, previous_cpu)
    with lock:
        state["cpu_sample"] = metrics["cpu"]
    if not (metrics["cpu"].get("raw") or metrics["memory"] or metrics["disks"] or metrics["processes"] or metrics["network"]):
        return False, "Connected, but the server returned no metrics", metrics
    return True, None, metrics

class Handler(BaseHTTPRequestHandler):
    def _json(self, code, payload):
        body = json.dumps(payload).encode(); self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/status":
            with lock: self._json(200, state.copy())
        elif path == "/api/refresh":
            with lock: profile = state["profile"]
            if not profile: self._json(409, {"error": "No SSH server selected", "connected": False}); return
            ok, error, metrics = refresh(profile)
            with lock: state.update(connected=ok, error=error, metrics=metrics)
            self._json(200, state.copy())
        elif path == "/": self._file(ROOT / "static/index.html", "text/html; charset=utf-8")
        else: self._json(404, {"error": "not found"})
    def do_POST(self):
        if urlparse(self.path).path != "/api/connection": self._json(404, {"error": "not found"}); return
        try: data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
        except (ValueError, json.JSONDecodeError): self._json(400, {"error": "invalid JSON"}); return
        try: profile = validate_profile(data)
        except ValueError as e: self._json(400, {"error": str(e)}); return
        with lock: state.update(profile=profile, connected=False, error=None, metrics=None, cpu_sample=None)
        self._json(200, state.copy())
    def _file(self, path, content_type):
        try: body = path.read_bytes()
        except FileNotFoundError: self._json(404, {"error": "not found"}); return
        self.send_response(200); self.send_header("Content-Type", content_type); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def log_message(self, *_): pass

def main():
    p = argparse.ArgumentParser(); p.add_argument("--bind", default="127.0.0.1"); p.add_argument("--port", type=int, default=8765); args = p.parse_args()
    print(f"SSH panel listening on http://{args.bind}:{args.port}", flush=True)
    ThreadingHTTPServer((args.bind, args.port), Handler).serve_forever()
if __name__ == "__main__": main()
