"""Nightfall matchmaking lives in one process until state is shared."""
import os
import shlex
import sys


def check_workers():
    args = [*sys.argv[1:], *shlex.split(os.getenv("GUNICORN_CMD_ARGS", ""))]
    counts = [os.getenv(name, "1") for name in ("WEB_CONCURRENCY", "UVICORN_WORKERS", "GUNICORN_WORKERS")]
    for index, arg in enumerate(args):
        if arg in ("--workers", "-w"):
            counts.append(args[index + 1])
        elif arg.startswith("--workers="):
            counts.append(arg.split("=", 1)[1])
        elif arg.startswith("-w") and arg[2:].isdigit():
            counts.append(arg[2:])
    if any(value != "1" for value in counts):
        raise RuntimeError("Nightfall requires exactly one worker. Set --workers 1 and WEB_CONCURRENCY=1.")
