import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { config } from "@/proxy";
import { INSTALL_STEPS, installWay } from "./install";

const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  windowsChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  windowsEdge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  macChrome: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  firefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  facebook: "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.0;]",
};

describe("installing the app", () => {
  it("shows the steps that fit each phone and computer", () => {
    expect(installWay(UA.iphone)).toBe("ios");
    expect(installWay(UA.iphoneChrome)).toBe("ios");
    expect(installWay(UA.ipad, 5)).toBe("ios");          // an iPad says it is a Mac, but has a touch screen
    expect(installWay(UA.macSafari, 0)).toBe("mac-safari");
    expect(installWay(UA.android)).toBe("android");
    expect(installWay(UA.samsung)).toBe("android");
    expect(installWay(UA.windowsChrome)).toBe("desktop");
    expect(installWay(UA.windowsEdge)).toBe("desktop");
    expect(installWay(UA.macChrome)).toBe("desktop");
    expect(installWay(UA.firefox)).toBe("firefox-desktop");
    expect(installWay(UA.facebook)).toBe("in-app");
    for (const help of Object.values(INSTALL_STEPS)) expect(help.steps.length).toBeGreaterThan(0);
  });

  it("gives browsers what they need to offer installing", () => {
    const m = manifest();
    expect(m).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone" });
    expect(m.icons?.some((i) => i.sizes === "192x192")).toBe(true);
    expect(m.icons?.some((i) => i.sizes === "512x512")).toBe(true);
    // The service worker is served to everyone, signed in or not, and it caches nothing.
    expect(new RegExp(`^${config.matcher[0]}$`).test("/sw.js")).toBe(false);
    const sw = readFileSync("public/sw.js", "utf8");
    expect(sw).toContain('addEventListener("fetch"');
    expect(sw).not.toMatch(/caches\.|cache\.put|cache\.add/);
  });
});
