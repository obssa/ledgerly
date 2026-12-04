import { BRAND } from "./brand";

/**
 * Where people get help beyond the guide: the support address the people running this deployment chose, from the web
 * server's settings (SUPPORT_EMAIL in shared/web.env, docs/runbook/cpanel.md). Read per request, so one built image
 * serves any deployment. Never written into the code: with none set, nothing offers to email anyone.
 *
 * Only a plain address is used (one @, nothing that would change a mailto: link: no spaces, quotes, brackets, ?, &, #
 * or %): anything else counts as not set.
 */
export function supportEmail(value: string | undefined = process.env.SUPPORT_EMAIL): string | null {
  const address = value?.trim() ?? "";
  return /^[^\s@<>"'(),;:\\?&#%/]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(address)
    ? address
    : null;
}

/** A mailto: link to support with a subject, and a body that says what helps and what never to send. */
export function supportMailto(address: string, reference?: string): string {
  const subject = `Help with ${BRAND}`;
  const body = [
    "What I was doing (the page and what I clicked):",
    "",
    "The exact message I saw:",
    "",
    ...(reference ? [`Reference: ${reference}`, ""] : []),
    "(Never send your password or authenticator codes.)",
  ].join("\n");
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
