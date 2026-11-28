// GET  /api/zepto?brand=Pintola     -> the Zepto crawl's status, and that brand's results in the latest CSV
// POST /api/zepto {action, keywords?} -> "start" (optionally with your own keyword list) | "kill"   (see lib/zeptoRun.js)
import { zepto } from "../../../lib/zepto.js";
import { killZepto, shownCsv, startZepto, zeptoStatus } from "../../../lib/zeptoRun.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// the latest finished crawl (Part 1's CSV until a crawl with other keywords finishes)
const view = (brand) => ({ run: zeptoStatus(), data: zepto(brand || "Pintola", shownCsv()) });

export async function GET(req) {
  return Response.json(view(new URL(req.url).searchParams.get("brand")));
}

export async function POST(req) {
  const { action, brand, keywords, fresh } = await req.json().catch(() => ({}));
  const run = { start: startZepto, kill: killZepto }[action];
  if (!run) return Response.json({ error: "action must be start or kill" }, { status: 400 });
  const { error } = action === "start" ? startZepto(keywords, Boolean(fresh)) : run();
  return Response.json({ ...view(brand), error }, { status: error ? 409 : 200 });
}
