#!/usr/bin/env python3
"""Crawl, then check: what the page's crawler panel starts. The same as running the two by hand.

    python pipeline/run.py [any crawl.py option, e.g. --db data/quickshelf.db]

One process, so killing it kills both steps. Killed mid-crawl, the next run carries on from the
pages already stored; checks.py only runs once the crawl has finished.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import checks, crawl  # noqa: E402

args = sys.argv[1:]
crawl.main(args)
db = args[args.index("--db") + 1] if "--db" in args else "data/quickshelf.db"
print("running checks", flush=True)
checks.main(["--db", db])
print("ready", flush=True)
