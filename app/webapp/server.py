#!/usr/bin/env python3
"""Smart Cloth Pattern Cutter - PC web app server.

Serves the app (this folder) and, if the generated dataset is found, a small read-only
dataset API used by the "Dataset" page (stats, photo browser, detector evaluation).

    python server.py                       # opens http://localhost:8000
    python server.py --port 8080 --dataset "E:/Project DS/scpc_dataset" --no-browser
Only the Python standard library is needed.
"""
import argparse
import csv
import json
import os
import random
import sys
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DS = os.path.join(os.path.dirname(HERE), "scpc_dataset")


class Dataset:
    def __init__(self, path):
        self.path = os.path.abspath(path)
        self.rows = None
        self.summary = None
        self.lock = threading.Lock()

    def available(self):
        return os.path.isfile(os.path.join(self.path, "labels", "index.csv"))

    def load(self):
        with self.lock:
            if self.rows is not None:
                return
            with open(os.path.join(self.path, "labels", "index.csv"), encoding="utf-8") as fh:
                self.rows = list(csv.DictReader(fh))
            card = {}
            cp = os.path.join(self.path, "dataset_card.json")
            if os.path.isfile(cp):
                with open(cp, encoding="utf-8") as fh:
                    card = json.load(fh)
            size = 0
            for d, _, files in os.walk(self.path):
                for f in files:
                    try:
                        size += os.path.getsize(os.path.join(d, f))
                    except OSError:
                        pass
            counts = {}
            for key, title in (("difficulty", "Difficulty"), ("background", "Background"), ("fabric", "Fabric"),
                               ("typed_case", "Typed size case"), ("occluder", "Hand or tape on cloth"), ("colour", "Cloth colour")):
                c = {}
                for r in self.rows:
                    v = r.get(key) or "none"
                    c[v] = c.get(v, 0) + 1
                counts[title] = c
            splits = {}
            for r in self.rows:
                splits[r["split"]] = splits.get(r["split"], 0) + 1
            masks_dir = os.path.join(self.path, "masks")
            self.summary = {
                "available": True, "path": self.path, "size_gb": round(size / 1024 ** 3, 3),
                "photos": len(self.rows), "masks": len(os.listdir(masks_dir)) if os.path.isdir(masks_dir) else 0,
                "videos": card.get("videos", 0), "frames": card.get("frames", 0), "customers": card.get("customers", 0),
                "jobs": sum(card.get("jobs", {}).values()) if isinstance(card.get("jobs"), dict) else card.get("jobs", 0),
                "splits": splits, "counts": counts,
            }

    def label(self, image):
        with open(os.path.join(self.path, "labels", image[:-4] + ".json"), encoding="utf-8") as fh:
            j = json.load(fh)
        keep = ("corners_px", "real_length_in", "real_width_in", "typed_length_in", "typed_width_in", "typed_case",
                "difficulty", "background", "fabric", "colour", "occluder", "cut_off", "width", "height")
        return {k: j.get(k) for k in keep}


class Handler(SimpleHTTPRequestHandler):
    ds = None

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=HERE, **kw)

    def log_message(self, fmt, *args):  # keep the console quiet
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urlparse(self.path)
        p = unquote(u.path)
        if p.startswith("/api/ds/"):
            return self.api(p, parse_qs(u.query))
        if p.startswith("/ds/"):
            return self.ds_file(p[4:])
        return super().do_GET()

    def api(self, p, q):
        ds = self.ds
        if not ds.available():
            return self.send_json({"available": False, "path": ds.path})
        ds.load()
        if p == "/api/ds/summary":
            return self.send_json(ds.summary)
        if p == "/api/ds/list":
            try:
                n = max(1, min(500, int(q.get("n", ["12"])[0])))
            except ValueError:
                n = 12
            rows = ds.rows
            split = q.get("split", [""])[0]
            diff = q.get("difficulty", [""])[0]
            if split:
                rows = [r for r in rows if r["split"] == split]
            if diff:
                rows = [r for r in rows if r["difficulty"] == diff]
            if q.get("random", ["0"])[0] == "1":
                rows = random.sample(rows, min(n, len(rows)))
            else:  # evenly spread, same photos every time
                step = max(1, len(rows) // n)
                rows = rows[::step][:n]
            return self.send_json([{"image": r["image"], "label": ds.label(r["image"])} for r in rows])
        return self.send_json({"error": "unknown"}, 404)

    def ds_file(self, rel):
        # only photos and masks, never anything outside the dataset folder
        parts = rel.split("/")
        if len(parts) != 2 or parts[0] not in ("images", "masks") or ".." in rel or "\\" in rel:
            return self.send_error(404)
        full = os.path.join(self.ds.path, parts[0], parts[1])
        if not os.path.isfile(full):
            return self.send_error(404)
        with open(full, "rb") as fh:
            data = fh.read()
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg" if full.endswith(".jpg") else "image/png")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    ap = argparse.ArgumentParser(description="Smart Cloth Pattern Cutter web app")
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--host", default="127.0.0.1", help="use 0.0.0.0 to open it from other devices on your Wi-Fi")
    ap.add_argument("--dataset", default=DEFAULT_DS)
    ap.add_argument("--no-browser", action="store_true")
    a = ap.parse_args()
    Handler.ds = Dataset(a.dataset)
    srv = ThreadingHTTPServer((a.host, a.port), Handler)
    url = "http://localhost:%d/" % a.port
    print("Smart Cloth Pattern Cutter is running at", url)
    print("Dataset:", Handler.ds.path, "(found)" if Handler.ds.available() else "(not found - Dataset page hidden)")
    print("Press Ctrl+C to stop.")
    if not a.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    srv.server_close()


if __name__ == "__main__":
    sys.exit(main())
