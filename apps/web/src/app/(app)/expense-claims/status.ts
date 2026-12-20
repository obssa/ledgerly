/** What an expense claim's status is called, and its colour, on the list and on the claim's page (083). */
export const CLAIM_STATUS: Record<string, { label: string; tone: "neutral" | "warn" | "good" }> = {
  draft: { label: "Draft", tone: "neutral" }, awaiting_approval: { label: "Awaiting approval", tone: "warn" },
  posted: { label: "Approved, to be paid", tone: "warn" }, part_paid: { label: "Part paid", tone: "warn" }, paid: { label: "Paid", tone: "good" }, void: { label: "Void", tone: "neutral" },
};
