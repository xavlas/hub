// Streams a CodeGraph index through the adapter in a process of its own, with the V8 flags of the producer-codegraph
// service, and prints what it measured as one JSON line.
// usage: node <NODE_OPTIONS of producer-codegraph> stream-probe.ts <codegraph.db> <scratch.db>
import { configFromEnv } from "../src/config.ts";
import { openIndex } from "../src/index-db.ts";
import { items } from "../src/mapping.ts";
import { chunks } from "../src/submit.ts";

const [db, scratch] = process.argv.slice(2) as [string, string];
const baseline = process.memoryUsage().rss;
const started = Date.now();
let maxRss = baseline;
let total = 0;
let largest = 0;
const idx = openIndex(db, scratch);
try {
  for (const chunk of chunks(
    items(idx, configFromEnv({ WORKDIR: "/nonexistent" })),
    5000,
    8 * 1024 * 1024 - 64 * 1024,
  )) {
    total += chunk.length;
    largest = Math.max(largest, chunk.length);
    maxRss = Math.max(maxRss, process.memoryUsage().rss);
  }
} finally {
  idx.close();
}
console.log(JSON.stringify({ total, largest, baseline, maxRss, ms: Date.now() - started }));
