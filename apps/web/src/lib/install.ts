/**
 * Installing Evenbooks as an app (components/InstallApp.tsx). Chrome, Edge and Samsung Internet let the page offer
 * their install window; iPhones, iPads and Safari on a Mac never do, and Firefox on a computer cannot install at all.
 * So where the browser gives no window, the app shows the steps for that browser instead: the button is always there.
 */

export type InstallWay = "ios" | "android" | "mac-safari" | "firefox-desktop" | "in-app" | "desktop";

/** Which steps fit this browser, from its user agent (and touch points: an iPad says it is a Mac). */
export function installWay(userAgent: string, touchPoints = 0): InstallWay {
  const ua = userAgent;
  // Apps that open links in their own window (Facebook, Instagram, LinkedIn, TikTok, Telegram, Line) cannot install.
  if (/FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|BytedanceWebview|musical_ly|Telegram|\bLine\//.test(ua)) return "in-app";
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Firefox\//.test(ua)) return "firefox-desktop";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\//.test(ua)) return "mac-safari";
  return "desktop";
}

export const INSTALL_STEPS: Record<InstallWay, { title: string; steps: string[]; note?: string }> = {
  ios: {
    title: "On an iPhone or iPad",
    steps: [
      "Tap the Share button (a square with an arrow pointing up). In Safari it is in the bar at the bottom or top of the screen; in Chrome it is at the right of the address bar.",
      "Scroll down the list and tap Add to Home Screen.",
      "Tap Add. Evenbooks is now on your home screen; open it from there.",
    ],
    note: "If you do not see Add to Home Screen, tap Edit Actions at the bottom of the list and add it.",
  },
  android: {
    title: "On an Android phone or tablet",
    steps: [
      "Open the browser's menu: the three dots (⋮) at the top right in Chrome, or the three lines (☰) at the bottom in Samsung Internet.",
      "Tap Install app, or Add to Home screen (in Samsung Internet: Add page to, then Home screen).",
      "Tap Install. Evenbooks is now with your other apps; open it from there.",
    ],
  },
  "mac-safari": {
    title: "In Safari on a Mac",
    steps: [
      "In the menu bar at the top of the screen, choose File, then Add to Dock.",
      "Click Add. Evenbooks opens from the Dock and Launchpad in its own window.",
    ],
    note: "Add to Dock needs macOS Sonoma (14) or later. On an older Mac, use Chrome or Microsoft Edge.",
  },
  "firefox-desktop": {
    title: "In Firefox on a computer",
    steps: [
      "Firefox on a computer cannot install web apps.",
      "Open app.evenbooks.net in Google Chrome or Microsoft Edge, sign in, and choose Install app there.",
    ],
  },
  "in-app": {
    title: "Inside another app",
    steps: [
      "This page is open inside another app's browser, which cannot install apps.",
      "Tap the menu (⋮ or …) and choose Open in browser (or Open in Chrome or Safari), then choose Install app there.",
    ],
  },
  desktop: {
    title: "In Chrome or Microsoft Edge on a computer",
    steps: [
      "Click the install icon at the right end of the address bar (a small screen with a down arrow).",
      "No icon? Chrome: open the menu (⋮), choose Cast, save and share, then Install page. Edge: open the menu (…), choose Apps, then Install this site as an app.",
      "Click Install. Evenbooks opens in its own window, from the Start menu, the taskbar or the Dock.",
    ],
    note: "If the browser offers Open instead of Install, Evenbooks is already installed on this computer.",
  },
};
