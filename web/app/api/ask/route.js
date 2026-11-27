import { ask, AskError } from "../../../lib/ask.js";

export const runtime = "nodejs";

export async function POST(req) {
  let history;
  try {
    ({ history } = await req.json());
  } catch {
    return Response.json({ error: "Body must be JSON: {history: [...]}" }, { status: 400 });
  }
  const ok = Array.isArray(history) && history.length > 0 && history.length <= 40 &&
    history.every((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.length <= 4000) &&
    history.at(-1).role === "user";
  if (!ok) return Response.json({ error: "history must be [{role, content}] ending with a user message" }, { status: 400 });
  try {
    return Response.json(await ask(history));
  } catch (e) {
    console.error(e);
    if (e instanceof AskError) return Response.json({ error: e.status === 503 ? e.message : `Model API error (${e.status})` }, { status: e.status === 503 ? 503 : 502 });
    return Response.json({ error: "Something went wrong." }, { status: 500 });
  }
}
