import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { config } from "@/proxy";
import { BRAND, TAGLINE } from "./brand";

describe("the browser tab and the installed app", () => {
  it("names the product with its tagline and shows its own logo, never the framework's", () => {
    const m = manifest();
    expect(m.name).toBe(`${BRAND} · ${TAGLINE}`);
    expect(m.short_name).toBe(BRAND);
    for (const icon of m.icons ?? []) expect(existsSync(`public${icon.src}`), icon.src).toBe(true);
    for (const file of ["src/app/favicon.ico", "src/app/icon.svg", "src/app/apple-icon.png"]) expect(existsSync(file), file).toBe(true);
  });

  it("serves the icons and the manifest without asking to sign in first", () => {
    const signIn = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/favicon.ico", "/icon.svg", "/apple-icon.png", "/icon-192.png", "/manifest.webmanifest", "/guide", "/guide/sales/invoices", "/guide/shots/sales-invoices-list.png"]) expect(signIn.test(path), path).toBe(false);
    expect(signIn.test("/invoices")).toBe(true);
  });
});
