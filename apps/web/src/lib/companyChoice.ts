/**
 * Which company a signed-in person opens when none is chosen (just signed in, or the choice was lost), and where they
 * go next (25 Dec 2026):
 * - one company still in use: it opens straight away, as there is nothing to choose;
 * - several: the company chooser (/companies), with no company open until one is chosen;
 * - only archived companies: the one opens (it can still be read and exported), several go to the chooser;
 * - none at all: company setup.
 */
export function chooseCompany(companies: { id: string; status?: string | null }[]): { companyId?: string; to: string } {
  if (companies.length === 0) return { to: "/onboarding" };
  const live = companies.filter((c) => c.status !== "archived");
  if (live.length === 1) return { companyId: live[0].id, to: "/" };
  if (live.length === 0 && companies.length === 1) return { companyId: companies[0].id, to: "/" };
  return { to: "/companies" };
}
