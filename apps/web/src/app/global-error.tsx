"use client";

import { useEffect } from "react";
import { isStaleBuild, reloadOnceForStaleBuild } from "@/lib/stale";
import { signOut } from "@/app/(auth)/actions";

/**
 * The last resort, when even the app's frame failed. A tab left open across a release reloads itself once;
 * otherwise a plain page with a way back (it has its own <html>, so no app styles can be assumed).
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    if (isStaleBuild(error)) reloadOnceForStaleBuild(sessionStorage, () => window.location.reload());
  }, [error]);

  return (
    <html lang="en">
      <head><title>This page didn&apos;t load · Evenbooks</title></head>
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#f5f7f6", color: "#0e1a17", fontFamily: "Inter, system-ui, sans-serif" }}>
        <main role="alert" style={{ maxWidth: 440, padding: 28, textAlign: "center", background: "#fff", border: "1px solid #e2e7e4", borderRadius: 16 }}>
          <h1 style={{ fontSize: 20, margin: 0 }}>This page didn&apos;t load</h1>
          <p style={{ fontSize: 14, color: "#56665f" }}>
            {isStaleBuild(error) ? "Evenbooks was updated while this tab was open. Reload to get the new version." : "Something went wrong. Nothing you entered was changed."}
          </p>
          <button type="button" onClick={() => window.location.reload()}
            style={{ marginTop: 8, padding: "10px 16px", borderRadius: 10, border: "1px solid #0f766e", background: "#0f766e", color: "#fff", fontWeight: 600, cursor: "pointer" }}>
            Reload the page
          </button>
          <form action={signOut} data-signout="" style={{ marginTop: 10 }}>
            <button type="submit" style={{ border: 0, background: "none", color: "#56665f", fontSize: 13, fontWeight: 600, textDecoration: "underline", cursor: "pointer" }}>
              Sign out
            </button>
          </form>
          {/* A whole page load: nothing of the app can be assumed here. */}
          <p style={{ fontSize: 13, color: "#56665f", marginTop: 8 }}>
            Keeps happening? <a href={error.digest ? `/help?ref=${encodeURIComponent(error.digest)}` : "/help"} style={{ color: "#0f766e", fontWeight: 600 }}>Get help</a>
          </p>
          {error.digest ? (
            <p style={{ fontSize: 12, color: "#627069" }}>Reference {error.digest}</p>
          ) : (
            <p style={{ fontSize: 11.5, color: "#627069", fontFamily: "monospace", textAlign: "left", wordBreak: "break-word" }}>
              Details: {`${error.name}: ${error.message}`.slice(0, 300)} · {typeof window !== "undefined" ? window.location.pathname : ""}
            </p>
          )}
        </main>
      </body>
    </html>
  );
}
