import Anthropic from "@anthropic-ai/sdk";
import { ask } from "../../../lib/ask.js";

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
  if (!process.env.ANTHROPIC_API_KEY)
    return Response.json({ error: "ANTHROPIC_API_KEY is not set on the server." }, { status: 503 });
  try {
    return Response.json(await ask(history));
  } catch (e) {
    const status = e instanceof Anthropic.APIError ? e.status ?? 502 : 500;
    console.error(e);
    return Response.json({ error: e instanceof Anthropic.APIError ? `Model API error (${e.status})` : "Something went wrong." }, { status });
  }
}
