/**
 * What the company set-up form says after it tried to keep itself (PUT /onboarding/draft). Plain code with no server
 * imports, so the form in the browser can use it; the draft itself is made on the server (lib/onboardingDraft.ts).
 */
export type DraftResult = "saved" | "signed_out" | "refused" | "unavailable" | "offline";

/** The answer of PUT /onboarding/draft, as the form reads it. A fetch that never reached the server is "offline". */
export function draftResult(status: number): DraftResult {
  if (status >= 200 && status < 300) return "saved";
  if (status === 401 || status === 403) return "signed_out"; // or an account that keeps no drafts: nothing to say
  if (status === 422) return "refused";
  return "unavailable";
}

export const DRAFT_MESSAGES: Record<Exclude<DraftResult, "signed_out">, string> = {
  saved: "Saved. You can come back to it any time.",
  refused: "Not kept yet: something typed is not valid. Create company shows what to change.",
  unavailable: "Not kept just now. It tries again with your next change.",
  offline: "Not kept: this device seems to be offline.",
};
