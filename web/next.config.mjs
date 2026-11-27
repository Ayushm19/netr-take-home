// The read-only snapshot (npm run snapshot) is read at runtime, so tell the bundler to ship it.
const snapshot = ["./data/snapshot.db"];
export default {
  outputFileTracingIncludes: { "/": snapshot, "/report": snapshot, "/api/ask": snapshot, "/api/crawl": snapshot },
};
