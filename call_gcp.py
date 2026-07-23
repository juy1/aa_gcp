"""
call_gcp.py - generic dispatcher so Node can call real functions from gcs.py.

Usage:
    python3 call_gcp.py <function_name> '<json_args>'

IMPORTANT: some gcp.* functions (e.g. upload_to_gcs_fsspec) print progress
messages to stdout internally. Since Node parses stdout as JSON, any such
prints would corrupt the output. To keep the contract "stdout == exactly one
JSON line" intact regardless of what the called function does internally,
we redirect stdout to a buffer for the duration of the call and replay it
to stderr afterward (visible in logs, but not parsed by Node).
"""
import sys
import io
import json
import contextlib

# Force UTF-8 stdout/stderr regardless of the VM's locale settings — without
# this, printing Hebrew filenames can silently garble output (and in some
# locales, raise UnicodeEncodeError), which then corrupts what Node parses.
sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

import gcs as gcp


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "usage: call_gcp.py <function_name> [json_args]"}))
        sys.exit(1)

    func_name = sys.argv[1]
    raw_args = sys.argv[2] if len(sys.argv) > 2 else "{}"

    try:
        args = json.loads(raw_args)
    except json.JSONDecodeError as e:
        print(json.dumps({"error": f"invalid JSON args: {e}"}))
        sys.exit(1)

    func = getattr(gcp, func_name, None)
    if func is None or not callable(func):
        print(json.dumps({"error": f"'{func_name}' is not a callable gcp.* function"}))
        sys.exit(1)

    captured = io.StringIO()
    try:
        with contextlib.redirect_stdout(captured):
            result = func(**args)
    except Exception as e:
        # Surface anything the function printed before it failed, for debugging.
        if captured.getvalue():
            print(captured.getvalue(), file=sys.stderr)
        print(json.dumps({"error": f"{type(e).__name__}: {e}"}))
        sys.exit(1)

    # Replay the function's own progress logs to stderr — visible to whoever
    # reads Node's stderr/console, but never mixed into the JSON stdout line.
    if captured.getvalue():
        print(captured.getvalue(), file=sys.stderr)

    print(json.dumps({"result": result}, default=str, ensure_ascii=False))


if __name__ == "__main__":
    main()
