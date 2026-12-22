// The gate of the AI in the browser (the assistant, step 13): `node e2e/on-device-gate.mjs [scores.json]`, from apps/web.
//
// Builds e2e/on-device/harness.ts, serves it on this computer only (127.0.0.1) and prints the address. Open it in a
// Chrome that has the built-in model and press Run (Chrome needs the click to fetch its model the first time). The page
// reads the sealed sets of step 1 and step 4 twice, without the model and with it, by the panel's own rules, and sends
// back only the scores, which are printed here and written to the file named. No case is printed, here or there.
//
// It passes when, with the model: the guide's answers are right in the first three at least as often as without it,
// the requests are read right at least as often, one of the two is better, and a wrong action is offered for at most
// 5% of the requests (step 4's own bar) and no more often than without it.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const web = fileURLToPath(new URL("..", import.meta.url));
const sets = join(web, "src/lib/assist");
const out = mkdtempSync(join(tmpdir(), "on-device-gate-"));
const scoresFile = process.argv[2] ?? null;

await build({
  root: web,
  logLevel: "warn",
  configFile: false,
  resolve: { alias: { "@": join(web, "src") } },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: { outDir: out, emptyOutDir: true, lib: { entry: join(web, "e2e/on-device/harness.ts"), formats: ["es"], fileName: () => "harness.js" }, minify: false },
});

const page = `<!doctype html><meta charset="utf-8"><title>Assistant: the AI in the browser, gate</title>
<body style="font:15px system-ui;margin:40px;max-width:640px">
<h1 style="font-size:20px">The AI in the browser: the gate</h1>
<p>Press Run in a Chrome that has the built-in model. Chrome may fetch it first. Only the scores leave this page.</p>
<button id="go" style="font-size:15px;padding:8px 16px">Run</button>
<p id="status" role="status"></p>
<script type="module" src="/harness.js"></script></body>`;

const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/") return res.writeHead(200, { "content-type": "text/html" }).end(page);
  if (req.method === "GET" && req.url === "/harness.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(readFileSync(join(out, "harness.js")));
  if (req.method === "GET" && req.url === "/sets") {
    const rows = JSON.parse(readFileSync(join(sets, "heldout.json"), "utf8"));
    const said = JSON.parse(readFileSync(join(sets, "said.heldout.json"), "utf8"));
    return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ rows, said }));
  }
  if (req.method === "POST" && req.url === "/score") {
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 10_000) req.destroy(); });
    req.on("end", () => {
      res.writeHead(204).end();
      const s = JSON.parse(body);
      finish(s);
    });
    return;
  }
  res.writeHead(404).end();
});

function finish(s) {
  if (s.unavailable) {
    console.log("RESULT: this browser has no built-in AI; nothing was measured.");
  } else {
    const pct = (n, of) => `${((100 * n) / of).toFixed(1)}%`;
    const g = s.guide, a = s.actions;
    console.log(`guide questions (${g.of} unseen): right in the first three ${pct(g.without.three, g.of)} without, ${pct(g.with.three, g.of)} with; right first ${pct(g.without.first, g.of)} without, ${pct(g.with.first, g.of)} with; model asked ${g.asked} times`);
    console.log(`requests (${a.of}): read right ${pct(a.without.right, a.of)} without, ${pct(a.with.right, a.of)} with; wrong action offered ${a.without.wrong} without, ${a.with.wrong} with; model asked ${a.asked} times`);
    console.log(`time: ${(s.ms / 1000).toFixed(0)} s`);
    const notWorse = g.with.three >= g.without.three && a.with.right >= a.without.right;
    const better = g.with.three > g.without.three || a.with.right > a.without.right;
    const safe = a.with.wrong <= Math.max(a.without.wrong, 0) && a.with.wrong / a.of <= 0.05;
    console.log(`RESULT: ${notWorse && better && safe ? "PASS" : "FAIL"} (not worse: ${notWorse}, better on one: ${better}, wrong actions within the bar: ${safe})`);
  }
  if (scoresFile) writeFileSync(scoresFile, JSON.stringify(s, null, 2));
  server.close();
  rmSync(out, { recursive: true, force: true });
}

server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  console.log(`Open http://127.0.0.1:${port}/ in Chrome and press Run.`);
});
