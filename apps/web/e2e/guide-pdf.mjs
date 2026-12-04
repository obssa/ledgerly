// The user guide as a PDF: /guide/print printed by Chromium on A4, with the page number in the footer and the
// chapters and pages as bookmarks. Run against a server whose public/guide/shots holds the screenshots.
//
//   BASE  the web app, e.g. http://localhost:3000
//   OUT   the PDF to write (default ./evenbooks-user-guide.pdf)
import { chromium } from "playwright";

const base = process.env.BASE ?? "http://localhost:3000";
const out = process.env.OUT ?? "evenbooks-user-guide.pdf";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
await page.goto(`${base}/guide/print`, { waitUntil: "networkidle", timeout: 120_000 });
// Lazy images load only when near the screen: make them load now, and wait for every one.
await page.evaluate(async () => {
  for (const img of document.images) img.loading = "eager";
  await Promise.all([...document.images].map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; })));
});
const broken = await page.evaluate(() => [...document.images].filter((i) => i.naturalWidth === 0).map((i) => i.getAttribute("src")));
if (broken.length) console.log(`Missing images (${broken.length}):\n${broken.join("\n")}`);
await page.emulateMedia({ media: "print" });
const footer = `<div style="width:100%;font:8px Inter,Arial,sans-serif;color:#627069;padding:0 15mm;display:flex;justify-content:space-between">
  <span>Evenbooks user guide</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
const options = { path: out, format: "A4", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: footer,
  margin: { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" } };
try {
  await page.pdf({ ...options, outline: true, tagged: true });   // bookmarks and an accessible PDF, where supported
} catch {
  await page.pdf(options);
}
await browser.close();
console.log(`Wrote ${out}`);
// A guide without its screenshots is not a guide: written so it can be looked at, but the run fails.
if (broken.length) process.exitCode = 1;
