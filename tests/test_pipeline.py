"""End-to-end tests: real crawler + checks against copies of the mock.

    python -m unittest discover tests -v

This is the ONLY place that reads the mock's hidden config. The pipeline never
does. Tests use it two ways:
  * as ground truth: what the crawl and checks *should* have found;
  * to build variants (new seed, moved stores on, different broken day) so we
    know the checks find problems on their own rather than matching one dataset.
"""
import base64, importlib.util, json, re, socket, sqlite3, subprocess, sys, tempfile, time, unittest, urllib.request, zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import checks  # noqa: E402

MOCK_SRC = (ROOT / "quickshelf_mock.py").read_text(encoding="utf8")
BLOB_RE = re.compile(r'_BLOB = "([^"]*)"')


def decode_cfg(src=MOCK_SRC):
    return json.loads(zlib.decompress(base64.b64decode(BLOB_RE.search(src).group(1))))


class Mock:
    """A copy of quickshelf_mock.py with config overrides, running on a free port."""

    def __init__(self, tmp, rate=None, **overrides):
        self.cfg = {**decode_cfg(), **overrides}
        blob = base64.b64encode(zlib.compress(json.dumps(self.cfg).encode())).decode()
        src, n = BLOB_RE.subn('_BLOB = "%s"' % blob, MOCK_SRC)
        assert n == 1
        if rate:  # tests only: raise the server limit so runs take seconds, not minutes
            src, n = re.subn(r"BUCKET = Bucket\(\)", "BUCKET = Bucket(rate=%s, burst=%s)" % (rate, rate), src)
            assert n == 1
        path = Path(tmp) / "mock_variant.py"
        path.write_text(src, encoding="utf8")
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.base = "http://127.0.0.1:%d" % self.port
        self.proc = subprocess.Popen([sys.executable, "-I", str(path), "--port", str(self.port)],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                urllib.request.urlopen(self.base + "/health", timeout=1)
                break
            except OSError:
                time.sleep(0.1)
        spec = importlib.util.spec_from_file_location("mock_variant_%d" % self.port, path)
        self.mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.mod)  # for ground truth: mod.serp(store, keyword, day)

    def health(self):
        return json.loads(urllib.request.urlopen(self.base + "/health").read())["stats"]

    def stop(self):
        self.proc.kill()
        self.proc.wait()


def crawl(mock, db, start, end, rate=150, wait=True):
    cmd = [sys.executable, str(ROOT / "pipeline" / "crawl.py"), "--base", mock.base, "--db", str(db),
           "--from", start, "--to", end, "--rate", str(rate), "--backoff", "0.05"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if wait:
        out = p.communicate(timeout=600)[0]
        assert p.returncode == 0, out
        return out
    return p


def statuses(db, where="1"):
    return {(s, k, d): st for s, k, d, st in db.execute(
        "SELECT store_id, keyword, day, status FROM serp_status WHERE " + where)}


class Base:
    """Shared assertions; mixed into each scenario below (not collected on its own)."""
    overrides, start, end = {}, None, None
    server_rate = 1000  # unthrottled: 429 handling is tested in Resume, at the real limit

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        cls.mock = Mock(cls.tmp.name, rate=cls.server_rate, **cls.overrides)
        cls.dbpath = Path(cls.tmp.name) / "t.db"
        crawl(cls.mock, cls.dbpath, cls.start, cls.end)
        cls.db = sqlite3.connect(cls.dbpath)
        cls.log = checks.run(cls.db)
        cls.cfg = cls.mock.cfg

    @classmethod
    def tearDownClass(cls):
        cls.db.close()
        cls.mock.stop()
        cls.tmp.cleanup()

    def logged(self, check):
        return [m for c, _, m in self.log if c == check]

    def test_stored_rows_match_ground_truth(self):
        """Every search we call usable holds exactly what the platform really showed."""
        usable = self.db.execute("SELECT store_id, keyword, day, status FROM serp_status "
                                 "WHERE status IN ('full','first_screen_only','empty')").fetchall()
        self.assertGreater(len(usable), 100)
        for s, k, d, st in usable:
            ok_pages = {p for (p,) in self.db.execute("SELECT page FROM pages WHERE store_id=? AND keyword=? AND day=? "
                                                     "AND status='ok'", (s, k, d))}
            truth = [r for r in self.mock.mod.serp(s, k, d) if (r["position"] - 1) // 8 + 1 in ok_pages]
            got = [dict(position=p, product_id=pid, brand=b, price=pr, mrp=m, in_stock=bool(i), sponsored=bool(sp))
                   for p, pid, b, pr, m, i, sp in self.db.execute(
                    "SELECT position, product_id, brand, price, mrp, in_stock, sponsored FROM results "
                    "WHERE store_id=? AND keyword=? AND day=? ORDER BY position", (s, k, d))]
            want = [{f: r[f] for f in got[0]} for r in truth] if got else []
            self.assertEqual(got, want, (s, k, d))

    def test_alias_detected_and_only_alias(self):
        excluded = {s for (s, _, _), st in statuses(self.db).items() if st == "excluded"}
        self.assertEqual(excluded, set(self.cfg["alias"]))

    def test_broken_day_is_first_screen_only(self):
        """Pages 2-3 that never came back are flagged, not silently dropped or zeroed."""
        got = {(s, d) for (s, _, d), st in statuses(self.db).items() if st == "first_screen_only"}
        want = {(s, self.cfg["bad_day"]) for s in self.cfg["bad_stores"] if s not in self.cfg["alias"]}
        self.assertEqual(got, want)

    def test_real_empty_kept_as_empty(self):
        cities = dict(self.db.execute("SELECT store_id, city FROM stores"))
        want = {(s, k) for k, city in self.cfg["empty"] for s, c in cities.items()
                if c == city and s not in self.cfg["alias"]}
        got = {(s, k) for (s, k, _), st in statuses(self.db).items() if st == "empty"}
        self.assertEqual(got, want)
        self.assertTrue(self.logged("genuinely_empty"))
        self.assertFalse(self.logged("suspect_empty"))


class DefaultConfig(Base, unittest.TestCase):
    """The mock as shipped, around the broken day and the start of the Brawn push."""
    start, end = "2026-11-09", "2026-11-11"

    def test_hero_out_of_stock_visible(self):
        hero = self.mock.mod.HERO["product_id"]
        rows = self.db.execute("SELECT store_id, day, sightings, oos_sightings FROM v_stock WHERE product_id=? "
                               "AND day >= ?", (hero, self.cfg["hero_from"])).fetchall()
        out = {(s, d) for s, d, n, oos in rows if n == oos}
        for s in self.cfg["hero_out"]:
            self.assertIn((s, self.cfg["hero_from"]), out)

    def test_competitor_push_shows_in_metrics(self):
        def share(cond):
            return self.db.execute("SELECT avg(organic_share) FROM v_daily_kw_city WHERE brand='Peakfuel' AND "
                                   "keyword=? AND city=? AND " + cond, (self.cfg["push_kws"][0], self.cfg["push_city"])
                                   ).fetchone()[0]
        self.assertLess(share("day >= '%s'" % self.cfg["push_from"]), share("day < '%s'" % self.cfg["push_from"]) - 0.1)


class Reseeded(Base, unittest.TestCase):
    """New seed, different alias, moved stores ON, different broken day and empty shelf.
    Note S07 keeps S03's coordinates but is a real store here: it must NOT be flagged."""
    start, end = "2026-11-03", "2026-11-05"
    overrides = dict(seed="another-seed-42", alias={"S11": "S09"}, slow="S02", bad_day="2026-11-03",
                     bad_stores=["S08", "S10", "S12"], empty=[["granola", "Bengaluru"]],
                     moved={"day": "2026-11-04", "stores": ["S05", "S06"], "to": "S01"})

    def test_moved_store_days_not_measured(self):
        mv = self.cfg["moved"]
        for s in mv["stores"]:
            st = statuses(self.db, "store_id='%s' AND day='%s'" % (s, mv["day"]))
            self.assertEqual(set(st.values()), {"not_measured"}, s)
        self.assertEqual(len(self.logged("store_mismatch")), len(mv["stores"]))
        target = statuses(self.db, "store_id='%s' AND day='%s'" % (mv["to"], mv["day"]))
        self.assertNotIn("not_measured", set(target.values()))


class Resume(unittest.TestCase):
    """The shipped mock at its real rate limit; the crawler is told to go faster so it meets 429s."""

    def test_kill_and_restart_carries_on(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            mock = Mock(tmp)
            db = Path(tmp) / "r.db"
            try:
                p = crawl(mock, db, "2026-11-01", "2026-11-01", rate=30, wait=False)
                for _ in range(600):
                    time.sleep(0.1)
                    try:
                        n = sqlite3.connect(db).execute("SELECT count(*) FROM pages").fetchone()[0]
                    except sqlite3.OperationalError:
                        n = 0
                    if n >= 120:
                        break
                p.kill()  # hard kill, no cleanup
                p.wait()
                p.stdout.close()
                before = sqlite3.connect(db).execute("SELECT count(*) FROM pages WHERE status='ok'").fetchone()[0]
                self.assertGreater(before, 100)
                out = crawl(mock, db, "2026-11-01", "2026-11-01", rate=30)
                stored = int(re.search(r"\((\d+) pages already stored\)", out).group(1))
                self.assertEqual(stored, before)  # picked up exactly what was there
                con = sqlite3.connect(db)
                total_serps = con.execute("SELECT count(DISTINCT store_id||keyword||day) FROM pages").fetchone()[0]
                self.assertEqual(total_serps, 12 * 12)
                self.assertGreater(mock.health()["429"], 0)  # we hit the limit and still got everything
                for s, k, d in con.execute("SELECT store_id, keyword, day FROM pages WHERE page=1 AND status='ok'"):
                    n = con.execute("SELECT count(*) FROM results WHERE store_id=? AND keyword=? AND day=?",
                                    (s, k, d)).fetchone()[0]
                    full = len(mock.mod.serp(s, k, d))
                    if not con.execute("SELECT 1 FROM pages WHERE store_id=? AND keyword=? AND day=? AND status!='ok'",
                                       (s, k, d)).fetchone():
                        self.assertEqual(n, full, (s, k, d))
            finally:
                mock.stop()


if __name__ == "__main__":
    unittest.main()
