// Runs once when the server starts: arm the daily crawl (CRAWL_AT, default 08:00). Not on Vercel.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { schedule } = await import("./lib/crawl.js");
  schedule();
}
