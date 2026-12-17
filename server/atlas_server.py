#!/usr/bin/env python3
"""Local server for Physical AI Atlas.

Serves the static site and a small JSON API that lets the browser browse
registered projects (directory tree and files) and start, follow and stop the
tasks each project declares (data, simulation, training, evaluation,
deployment). Projects live in workspace/projects.json, which stays on this
computer (it is git-ignored).

Standard library only. Binds to 127.0.0.1 and accepts requests only from the
pages it serves.

    python server/atlas_server.py [--port 8765] [--open]
"""
import argparse
import json
import mimetypes
import os
import re
import shlex
import signal
import subprocess
import threading
import time
import uuid
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
WORKSPACE = ROOT / "workspace"
RUNS_DIR = WORKSPACE / "runs"
REGISTRY = WORKSPACE / "projects.json"
IGNORED = {".git", "__pycache__", ".venv", "node_modules", ".mypy_cache",
           ".pytest_cache", ".ipynb_checkpoints", ".idea", ".vscode"}
TASK_KINDS = {"check", "data", "simulate", "train", "evaluate", "deploy", "other"}
MAX_FILE_BYTES = 512 * 1024
MAX_RAW_BYTES = 25 * 1024 * 1024
MAX_ENTRIES = 3000
MAX_LOG_CHUNK = 256 * 1024
IS_WINDOWS = os.name == "nt"
VERSION = "0.1.0"
REGISTRY_LOCK = threading.Lock()
PORT = 8765


# ---------- registry ----------

def load_projects():
    if not REGISTRY.exists():
        return []
    return json.loads(REGISTRY.read_text(encoding="utf-8")).get("projects", [])


def save_projects(projects):
    WORKSPACE.mkdir(parents=True, exist_ok=True)
    tmp = REGISTRY.with_suffix(".tmp")
    tmp.write_text(json.dumps({"projects": projects}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, REGISTRY)


def find_project(project_id):
    return next((p for p in load_projects() if p.get("id") == project_id), None)


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40] or "item"


def public_project(project):
    """What the browser may see about a project."""
    return {
        "id": project["id"],
        "name": project.get("name", project["id"]),
        "description": project.get("description", ""),
        "path": project["path"],
        "runner": project.get("runner", {}).get("type", "local"),
        "attach": project.get("attach", []),
        "tasks": [{k: t.get(k) for k in ("id", "label", "kind", "real_robot", "command")}
                  for t in project.get("tasks", [])],
    }


def create_project(body):
    name = str(body.get("name", "")).strip()
    if not name:
        raise ValueError("A name is required.")
    runner = body.get("runner") or {"type": "local"}
    path = str(body.get("path", "")).strip()
    if runner.get("type") == "wsl":
        distro = str(runner.get("distro", "")).strip()
        cwd = str(runner.get("cwd", "")).strip()
        if not distro or not cwd.startswith("/"):
            raise ValueError("WSL projects need a distribution and an absolute Linux folder.")
        runner = {"type": "wsl", "distro": distro, "cwd": cwd}
        path = path or "\\\\wsl.localhost\\" + distro + cwd.replace("/", "\\")
    else:
        runner = {"type": "local"}
    if not path or not os.path.isdir(path):
        raise ValueError(f"Folder not found: {path or '(empty)'}")
    attach = [str(k) for k in body.get("attach", []) if k]
    with REGISTRY_LOCK:
        projects = load_projects()
        base = pid = slug(name)
        n = 2
        while any(p["id"] == pid for p in projects):
            pid, n = f"{base}-{n}", n + 1
        projects.append({"id": pid, "name": name, "description": str(body.get("description", "")).strip(),
                         "path": os.path.abspath(path) if runner["type"] == "local" else path,
                         "runner": runner, "attach": attach, "tasks": []})
        save_projects(projects)
    return pid


def update_project(project_id, change):
    with REGISTRY_LOCK:
        projects = load_projects()
        project = next((p for p in projects if p["id"] == project_id), None)
        if project is None:
            raise KeyError(project_id)
        result = change(project)
        save_projects(projects)
    return result


# ---------- files ----------

def resolve_inside(project, relative):
    """Absolute path of `relative` inside the project; refuses to leave it."""
    base = os.path.abspath(project["path"])
    target = os.path.abspath(os.path.join(base, relative or ""))
    if os.path.normcase(os.path.commonpath([base, target])) != os.path.normcase(base):
        raise PermissionError(relative)
    return target


def list_dir(project, relative):
    target = resolve_inside(project, relative)
    entries = []
    with os.scandir(target) as it:
        for entry in it:
            if entry.name in IGNORED:
                continue
            try:
                is_dir = entry.is_dir()
                size = 0 if is_dir else entry.stat().st_size
            except OSError:
                is_dir, size = False, 0
            entries.append({"name": entry.name, "dir": is_dir, "size": size})
            if len(entries) >= MAX_ENTRIES:
                break
    entries.sort(key=lambda e: (not e["dir"], e["name"].lower()))
    return entries


def read_file(project, relative):
    target = resolve_inside(project, relative)
    size = os.path.getsize(target)
    with open(target, "rb") as fh:
        raw = fh.read(MAX_FILE_BYTES + 1)
    if b"\0" in raw[:8192]:
        return {"path": relative, "size": size, "binary": True}
    return {"path": relative, "size": size, "binary": False,
            "truncated": len(raw) > MAX_FILE_BYTES,
            "text": raw[:MAX_FILE_BYTES].decode("utf-8", errors="replace")}


# ---------- runs ----------

class RunManager:
    """Starts declared tasks as processes and keeps a record and a log of each."""

    def __init__(self):
        self.lock = threading.Lock()
        self.live = {}  # run id -> (process, record)

    @staticmethod
    def _dir(project_id):
        path = RUNS_DIR / project_id
        path.mkdir(parents=True, exist_ok=True)
        return path

    def _save(self, record):
        path = self._dir(record["project"]) / f"{record['id']}.json"
        path.write_text(json.dumps(record, indent=2), encoding="utf-8")

    def _load(self, project_id, run_id):
        if not re.fullmatch(r"[0-9a-f-]+", run_id):
            return None
        path = self._dir(project_id) / f"{run_id}.json"
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None

    def list(self, project_id):
        records = []
        for path in sorted(self._dir(project_id).glob("*.json"), reverse=True)[:100]:
            record = json.loads(path.read_text(encoding="utf-8"))
            if record["status"] == "running" and record["id"] not in self.live:
                record["status"] = "lost"
                self._save(record)
            records.append(record)
        return records

    @staticmethod
    def _command(project, task, run_id):
        runner = project.get("runner", {"type": "local"})
        command = task["command"]
        env = dict(os.environ)
        if runner.get("type") == "wsl":
            pid_file = f"/tmp/atlas-{run_id}.pid"
            inner = (f"cd {shlex.quote(runner.get('cwd', '~'))} || exit 97; "
                     f"setsid bash -lc {shlex.quote(command)} & pid=$!; "
                     f"echo $pid > {pid_file}; wait $pid; code=$?; rm -f {pid_file}; exit $code")
            env["WSL_UTF8"] = "1"
            return ["wsl.exe", "-d", runner.get("distro", "Ubuntu"), "-e", "bash", "-c", inner], None, env
        if IS_WINDOWS:
            return ["cmd.exe", "/d", "/s", "/c", command], project["path"], env
        return ["bash", "-lc", command], project["path"], env

    def start(self, project, task):
        run_id = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4]
        log_path = self._dir(project["id"]) / f"{run_id}.log"
        argv, cwd, env = self._command(project, task, run_id)
        record = {
            "id": run_id, "project": project["id"], "task": task["id"],
            "label": task.get("label", task["id"]), "kind": task.get("kind", ""),
            "command": task["command"], "status": "running",
            "started": time.time(), "ended": None, "exit_code": None,
        }
        log = open(log_path, "wb")
        log.write(f"$ {task['command']}\n".encode("utf-8"))
        log.flush()
        kwargs = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if IS_WINDOWS else {"start_new_session": True}
        try:
            process = subprocess.Popen(argv, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT,
                                       stdin=subprocess.DEVNULL, **kwargs)
        except OSError as exc:
            log.write(f"Could not start: {exc}\n".encode("utf-8"))
            log.close()
            record.update(status="failed", ended=time.time())
            self._save(record)
            return record
        record["pid"] = process.pid
        self._save(record)
        with self.lock:
            self.live[run_id] = (process, record)
        threading.Thread(target=self._wait, args=(process, record, log), daemon=True).start()
        return record

    def _wait(self, process, record, log):
        code = process.wait()
        log.close()
        with self.lock:
            self.live.pop(record["id"], None)
        record.update(ended=time.time(), exit_code=code)
        if record.pop("stopping", False):
            record["status"] = "stopped"
        else:
            record["status"] = "succeeded" if code == 0 else "failed"
        self._save(record)

    def stop(self, project, run_id):
        with self.lock:
            entry = self.live.get(run_id)
        if not entry:
            return False
        process, record = entry
        record["stopping"] = True
        runner = project.get("runner", {"type": "local"})
        if runner.get("type") == "wsl":
            # Background jobs of a non-interactive shell ignore SIGINT: stop with SIGTERM, then SIGKILL.
            pid_file = f"/tmp/atlas-{run_id}.pid"
            script = (f"p=$(cat {pid_file} 2>/dev/null) || exit 0; kill -TERM -- -$p 2>/dev/null; "
                      f"for i in $(seq 20); do kill -0 -- -$p 2>/dev/null || exit 0; sleep 0.5; done; "
                      f"kill -KILL -- -$p 2>/dev/null; true")
            subprocess.Popen(["wsl.exe", "-d", runner.get("distro", "Ubuntu"), "-e", "bash", "-c", script],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        elif IS_WINDOWS:
            subprocess.Popen(["taskkill", "/T", "/F", "/PID", str(process.pid)],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            os.killpg(process.pid, signal.SIGTERM)
            threading.Timer(10, lambda: process.poll() is None and os.killpg(process.pid, signal.SIGKILL)).start()
        return True

    def log(self, project_id, run_id, offset):
        record = self._load(project_id, run_id)
        if record is None:
            return None
        path = self._dir(project_id) / f"{run_id}.log"
        text, new_offset = "", offset
        if path.exists():
            with open(path, "rb") as fh:
                fh.seek(offset)
                chunk = fh.read(MAX_LOG_CHUNK)
            text = chunk.decode("utf-8", errors="replace")
            new_offset = offset + len(chunk)
        live = run_id in self.live
        return {"text": text, "offset": new_offset, "status": "running" if live else record["status"],
                "exit_code": record.get("exit_code")}


RUNS = RunManager()


# ---------- HTTP ----------

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _error(self, status, message):
        self._json({"error": message}, status)

    def _trusted_host(self):
        # Blocks DNS rebinding: only our own address may be used as the host.
        return self.headers.get("Host", "") in {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}

    def _trusted_write(self):
        # Blocks cross-site requests: a custom header forces a CORS preflight, which this
        # server never approves, and any Origin must be this server.
        origin = self.headers.get("Origin")
        allowed = {f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}"}
        return self.headers.get("X-Atlas") == "1" and (origin is None or origin in allowed)

    def do_GET(self):
        url = urlparse(self.path)
        if not self._trusted_host():
            return self._error(HTTPStatus.FORBIDDEN, "untrusted host")
        if url.path.startswith(("/workspace", "/server", "/.git")):
            return self._error(HTTPStatus.NOT_FOUND, "not served")
        if not url.path.startswith("/api/"):
            return super().do_GET()
        query = parse_qs(url.query)
        parts = [unquote(p) for p in url.path.split("/")[2:]]
        try:
            if parts == ["health"]:
                return self._json({"ok": True, "version": VERSION})
            if parts == ["projects"]:
                return self._json({"projects": [public_project(p) for p in load_projects()]})
            if len(parts) >= 3 and parts[0] == "projects":
                project = find_project(parts[1])
                if project is None:
                    return self._error(HTTPStatus.NOT_FOUND, "unknown project")
                rel = query.get("path", [""])[0]
                if parts[2:] == ["tree"]:
                    return self._json({"path": rel, "entries": list_dir(project, rel)})
                if parts[2:] == ["file"]:
                    return self._json(read_file(project, rel))
                if parts[2:] == ["raw"]:
                    return self._raw(project, rel)
                if parts[2:] == ["runs"]:
                    return self._json({"runs": RUNS.list(project["id"])})
                if len(parts) == 5 and parts[2] == "runs" and parts[4] == "log":
                    result = RUNS.log(project["id"], parts[3], int(query.get("offset", ["0"])[0]))
                    if result is None:
                        return self._error(HTTPStatus.NOT_FOUND, "unknown run")
                    return self._json(result)
            return self._error(HTTPStatus.NOT_FOUND, "unknown endpoint")
        except PermissionError:
            return self._error(HTTPStatus.FORBIDDEN, "path outside the project")
        except FileNotFoundError:
            return self._error(HTTPStatus.NOT_FOUND, "no such file or folder")
        except OSError as exc:
            return self._error(HTTPStatus.INTERNAL_SERVER_ERROR, str(exc))

    def _raw(self, project, rel):
        target = resolve_inside(project, rel)
        size = os.path.getsize(target)
        ctype = mimetypes.guess_type(target)[0] or "application/octet-stream"
        if size > MAX_RAW_BYTES or not ctype.startswith("image/"):
            return self._error(HTTPStatus.FORBIDDEN, "only images up to 25 MB")
        with open(target, "rb") as fh:
            data = fh.read()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if not self._trusted_host() or not self._trusted_write():
            return self._error(HTTPStatus.FORBIDDEN, "untrusted request")
        url = urlparse(self.path)
        parts = [unquote(p) for p in url.path.split("/")[2:]]
        length = int(self.headers.get("Content-Length", 0) or 0)
        try:
            body = json.loads(self.rfile.read(length) or b"{}") if length else {}
        except ValueError:
            return self._error(HTTPStatus.BAD_REQUEST, "invalid JSON")
        try:
            if parts == ["projects"]:
                return self._json({"id": create_project(body)})
            if len(parts) < 3 or parts[0] != "projects":
                return self._error(HTTPStatus.NOT_FOUND, "unknown endpoint")
            project = find_project(parts[1])
            if project is None:
                return self._error(HTTPStatus.NOT_FOUND, "unknown project")
            pid = project["id"]
            if parts[2:] == ["attach"]:
                key = str(body.get("key", "")).strip()
                if not key:
                    raise ValueError("Missing key.")

                def attach(p):
                    keys = p.setdefault("attach", [])
                    if body.get("detach"):
                        p["attach"] = [k for k in keys if k != key]
                    elif key not in keys:
                        keys.append(key)
                update_project(pid, attach)
                return self._json({"ok": True})
            if parts[2:] == ["tasks"]:
                label, command = str(body.get("label", "")).strip(), str(body.get("command", "")).strip()
                kind = body.get("kind") if body.get("kind") in TASK_KINDS else "other"
                if not label or not command:
                    raise ValueError("A task needs a label and a command.")

                def add(p):
                    tasks = p.setdefault("tasks", [])
                    base = tid = slug(label)
                    n = 2
                    while any(t["id"] == tid for t in tasks):
                        tid, n = f"{base}-{n}", n + 1
                    tasks.append({"id": tid, "label": label, "kind": kind, "command": command,
                                  "real_robot": bool(body.get("real_robot"))})
                    return tid
                return self._json({"id": update_project(pid, add)})
            if len(parts) == 5 and parts[2] == "tasks" and parts[4] == "delete":
                def drop(p):
                    p["tasks"] = [t for t in p.get("tasks", []) if t["id"] != parts[3]]
                update_project(pid, drop)
                return self._json({"ok": True})
            if parts[2:] == ["runs"]:
                task = next((t for t in project.get("tasks", []) if t.get("id") == body.get("task")), None)
                if task is None:
                    return self._error(HTTPStatus.BAD_REQUEST, "unknown task")
                if task.get("real_robot") and not body.get("confirm"):
                    return self._json({"needs_confirm": True}, HTTPStatus.CONFLICT)
                return self._json(RUNS.start(project, task))
            if len(parts) == 5 and parts[2] == "runs" and parts[4] == "stop":
                return self._json({"stopping": RUNS.stop(project, parts[3])})
            return self._error(HTTPStatus.NOT_FOUND, "unknown endpoint")
        except ValueError as exc:
            return self._error(HTTPStatus.BAD_REQUEST, str(exc))
        except KeyError:
            return self._error(HTTPStatus.NOT_FOUND, "unknown project")


def main():
    global PORT
    parser = argparse.ArgumentParser(description="Physical AI Atlas local server")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--open", action="store_true", help="open the browser")
    args = parser.parse_args()
    PORT = args.port
    mimetypes.add_type("text/javascript", ".js")
    mimetypes.add_type("text/css", ".css")
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}/"
    print(f"Physical AI Atlas {VERSION} on {url}")
    print(f"Projects: {REGISTRY}" + ("" if REGISTRY.exists() else " (none yet; add one in the app)"))
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
