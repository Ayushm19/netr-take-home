// npm run snapshot: copy the checked crawl into web/data/snapshot.db for a read-only deploy (Vercel).
// Drops the raw page bodies (the site never reads them) and uses a rollback journal, because a
// read-only filesystem can't hold the -wal/-shm files WAL mode needs.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

const src = path.resolve(process.cwd(), "..", "data", "quickshelf.db");
const out = path.resolve(process.cwd(), "data", "snapshot.db");
mkdirSync(path.dirname(out), { recursive: true });
rmSync(out, { force: true });
const db = new DatabaseSync(src, { readOnly: true });
const [{ n }] = db.prepare("SELECT count(*) AS n FROM serp_status").all(); // fails loudly if the checks never ran
db.exec(`VACUUM INTO '${out.replaceAll("'", "''")}'`);
db.close();
const snap = new DatabaseSync(out);
snap.exec("ALTER TABLE pages DROP COLUMN raw; PRAGMA journal_mode = DELETE; VACUUM;");
snap.close();
console.log(`${out}: ${n} checked searches, ${(statSync(out).size / 1e6).toFixed(1)} MB`);
