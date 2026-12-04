import { describe, expect, it } from "vitest";
import { config } from "@/proxy";
import { recoveryCodesFile } from "./recoveryCodes";
import { supportEmail, supportMailto } from "./support";

describe("the support address", () => {
  it("is whatever the deployment set, and nothing when it set none", () => {
    expect(supportEmail("help@example.test")).toBe("help@example.test");
    expect(supportEmail("  help@example.test \n")).toBe("help@example.test");
    expect(supportEmail(undefined)).toBeNull();
    expect(supportEmail("")).toBeNull();
  });

  it("is never something that would change the mailto: link or is not an address", () => {
    for (const bad of ["help", "help@", "@example.test", "help@example", "a b@example.test", "help@example.test?cc=x@y.test",
      "help@example.test&body=x", "<help@example.test>", "Support <help@example.test>", "help@exa mple.test", "help@-example.test"]) {
      expect(supportEmail(bad), bad).toBeNull();
    }
  });

  it("opens an email with a subject and asks for what helps, never for a password or code", () => {
    const link = supportMailto("help@example.test", "abc123");
    expect(link.startsWith("mailto:help@example.test?subject=")).toBe(true);
    const body = decodeURIComponent(link.split("&body=")[1]);
    expect(body).toContain("Reference: abc123");
    expect(body).toContain("Never send your password or authenticator codes.");
    expect(decodeURIComponent(supportMailto("help@example.test").split("&body=")[1])).not.toContain("Reference");
  });

  it("the Help page opens without signing in (someone who cannot sign in needs it most)", () => {
    const signIn = new RegExp(`^${config.matcher[0]}$`);
    expect(signIn.test("/help")).toBe(false);
    expect(signIn.test("/helpers")).toBe(true);
  });
});

describe("the recovery codes file", () => {
  it("holds the codes one per line with how to use them, and nothing else of the account", () => {
    const file = recoveryCodesFile(["aaaa-bbbb", "cccc-dddd"], "Evenbooks", new Date(Date.UTC(2026, 11, 4, 12)));
    const lines = file.split("\r\n");
    expect(lines[0]).toBe("Evenbooks recovery codes");
    expect(lines).toContain("aaaa-bbbb");
    expect(lines).toContain("cccc-dddd");
    expect(file).toContain("4 Dec 2026");
    expect(file).toContain("Never send it to anyone.");
  });
});
