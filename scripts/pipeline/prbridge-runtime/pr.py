#!/usr/bin/env python3
"""Send one command to the Premiere marker-bridge panel and print its response."""
import json
import os
import sys
import time

DIR = os.path.expanduser("~/.prbridge")
CMD = os.path.join(DIR, "cmd.json")
RESP = os.path.join(DIR, "resp.json")
SEQ = os.path.join(DIR, "seq.txt")


def next_id():
    try:
        current = int(open(SEQ).read().strip())
    except Exception:
        current = int(time.time()) % 100000
    current += 1
    open(SEQ, "w").write(str(current))
    return current


def main():
    op = sys.argv[1]
    args = json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}
    timeout = float(sys.argv[3]) if len(sys.argv) > 3 else 120.0

    cid = next_id()
    tmp = CMD + ".tmp"
    with open(tmp, "w") as handle:
        json.dump({"id": cid, "op": op, "args": args}, handle)
    os.replace(tmp, CMD)

    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            response = json.load(open(RESP))
            if response.get("id") == cid:
                print(json.dumps(response, indent=2, ensure_ascii=False))
                sys.exit(0 if response.get("ok") else 1)
        except Exception:
            pass
        time.sleep(0.4)
    print(json.dumps({"id": cid, "ok": False, "error": "timeout waiting for Premiere"}))
    sys.exit(2)


main()
