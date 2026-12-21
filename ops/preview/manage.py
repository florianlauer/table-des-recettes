#!/usr/bin/python3 -I
import fcntl
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path("/var/lib/recettes-previews")
CONFIG = Path("/etc/recettes-preview/compose.yaml")
TTL = 5 * 86400
LIMIT = 3


def compose(instance, *args):
    return subprocess.run(
        ["/usr/bin/docker", "compose", "--env-file", "/dev/null", "-f", str(CONFIG),
         "-p", "recettes-" + instance, *args],
        env={"PATH": "/usr/bin:/bin", "INSTANCE": instance},
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True, check=True,
        timeout=120,
    ).stdout.strip()


def remove(record):
    compose(record.name, "down", "--volumes", "--timeout", "15")
    record.rmdir()


def manage(command, root, now):
    if command != "gc" and not re.fullmatch(r"(create|refresh|close) [1-9][0-9]{0,8}", command):
        raise SystemExit("Invalid preview command")
    active = {}
    for record in root.glob("pr-*"):
        if not re.fullmatch(r"pr-[1-9][0-9]{0,8}-[0-9a-f]{12}", record.name):
            raise SystemExit("Unexpected preview record")
        if now - record.stat().st_mtime >= TTL:
            remove(record)
        else:
            active[record.name.split("-")[1]] = record
    if command == "gc":
        return
    action, number = command.split()
    record = active.get(number)
    if action == "close":
        if record:
            remove(record)
        return
    if action == "refresh" and not record:
        raise SystemExit("Preview expired. Remove and add the preview label to recreate it.")
    created = record is None
    if created:
        if len(active) >= LIMIT:
            raise SystemExit("All three recipe previews are in use")
        if shutil.disk_usage(root).free < 5 * 1024**3:
            raise SystemExit("Less than 5 GiB free")
        record = root / f"pr-{number}-{secrets.token_hex(6)}"
        record.mkdir(mode=0o700)
    instance = record.name
    try:
        compose(instance, "up", "-d", "--wait", "--wait-timeout", "65")
        key = compose(instance, "exec", "-T", "backend", "./generate_admin_key.sh")
        if not re.fullmatch(re.escape(instance) + r"\|[a-fA-F0-9]+", key):
            raise SystemExit("Unexpected preview credential")
        return {"url": f"https://{instance}.recettes-pr.flauercase.dev",
                "adminKey": key, "created": created}
    except BaseException:
        if created:
            remove(record)
        raise


if __name__ == "__main__":
    os.umask(0o077)
    command = os.environ.get("SSH_ORIGINAL_COMMAND", "")
    if sys.argv[1:] == ["gc"]:
        command = "gc"
    elif command == "gc":
        raise SystemExit("Invalid preview command")
    with (ROOT / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        result = manage(command, ROOT, time.time())
        if result:
            print(json.dumps(result))
