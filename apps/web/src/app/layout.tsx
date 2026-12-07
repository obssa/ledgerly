import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ClosedSelects } from "@/components/ClosedSelects";
import { DomGuard } from "@/components/DomGuard";
import { FullText } from "@/components/FullText";
import { AmountFormat } from "@/components/AmountFormat";
import { LiveValidation } from "@/components/LiveValidation";
import { SearchableSelects } from "@/components/SearchableSelects";
import { BRAND, DESCRIPTION, TAGLINE, THEME_COLOR } from "@/lib/brand";

// The browser tab: "Invoices · Evenbooks" on a page, the name and tagline where a page has no title of its own. The
// icons (favicon.ico, icon.svg, apple-icon.png) and manifest.ts sit beside this file and are linked by Next.js.
export const metadata: Metadata = {
  title: { default: `${BRAND} · ${TAGLINE}`, template: `%s · ${BRAND}` },
  description: DESCRIPTION,
  applicationName: BRAND,
  appleWebApp: { title: BRAND, statusBarStyle: "default" },
  openGraph: { type: "website", siteName: BRAND, title: `${BRAND} · ${TAGLINE}`, description: DESCRIPTION },
};

export const viewport: Viewport = { themeColor: THEME_COLOR };

/**
 * Runs before anything else on every page. Keeps the browser's offer to install the app (Chrome, Edge and Samsung
 * Internet send it once, often before the page's own code has loaded) for the Install buttons (components/InstallApp),
 * notes when it was installed from this tab, and registers the service worker (public/sw.js) that lets every browser
 * offer installing.
 */
const INSTALL_SCRIPT = `(function(){var w=window,c=function(){w.dispatchEvent(new Event("eb-install-change"))};
w.addEventListener("beforeinstallprompt",function(e){e.preventDefault();w.__ebInstall=e;c()});
w.addEventListener("appinstalled",function(){w.__ebInstall=null;w.__ebInstalled=true;c()});
if("serviceWorker" in navigator){w.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})})}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <head>
        <script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} />
        {/* Loaded at runtime so builds work offline; swap for next/font when the build has network access. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- App Router root layout: applies to every page */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
        />
      </head>
      <body
        className="min-h-full font-sans"
        style={{ ["--font-inter" as string]: "'Inter'", ["--font-plex-mono" as string]: "'IBM Plex Mono'" }}
      >
        <DomGuard />
        {children}
        <SearchableSelects />
        <ClosedSelects />
        <LiveValidation />
        <AmountFormat />
        <FullText />
      </body>
    </html>
  );
}
