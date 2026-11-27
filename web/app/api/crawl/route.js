// GET  /api/crawl                    -> status
// POST /api/crawl {action}           -> "start" | "kill" | "reset"   (see lib/crawl.js)
import { kill, reset, start, status } from "../../../lib/crawl.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(status());
}

export async function POST(req) {
  const { action } = await req.json().catch(() => ({}));
  const run = { start, kill, reset }[action];
  if (!run) return Response.json({ error: "action must be start, kill or reset" }, { status: 400 });
  const { error } = await run();
  return Response.json({ ...status(), error }, { status: error ? 409 : 200 });
}
