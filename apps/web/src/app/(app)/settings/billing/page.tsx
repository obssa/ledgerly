import { Dt } from "@/components/Dt";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getSubscription } from "@/lib/data";
import { subscriptionStatus } from "@/lib/subscription";

export const metadata = { title: "Plan and billing" };

/** Settings, Plan and billing tab (QuickBooks: Billing and subscription): the plan, its status and how to pay. */
export default async function BillingSettingsPage() {
  const subscription = await getSubscription();

  return (
    <>
      <PageTitle title="Plan and billing" />

      <Card className="max-w-[760px]" label="Plan and billing">
        <h2 className="text-[19px] font-bold">Plan and billing</h2>
        {!subscription || subscription.demo ? (
          <p className="mt-1.5 text-sm text-muted">
            {subscription?.demo ? "Not available in the demo." : "No plan is set up for this company yet."}
          </p>
        ) : (
          <>
            <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3 text-sm">
              <div><dt className="text-muted">Plan</dt><dd className="font-semibold">{subscription.plan_name}</dd></div>
              <div><dt className="text-muted">Status</dt><dd><Pill tone={subscription.read_only ? "bad" : subscription.status === "active" ? "good" : "warn"}>{subscriptionStatus(subscription)}</Pill></dd></div>
              {subscription.until && <div><dt className="text-muted">{subscription.status === "trial" ? "Trial ends" : "Paid until"}</dt><dd className="num"><Dt v={subscription.until} /></dd></div>}
            </dl>
            {subscription.instructions && (
              <div className="mt-4 rounded-lg border border-line p-3 text-[13px]">
                <p className="font-semibold">How to pay</p>
                <p className="mt-1 whitespace-pre-line">{subscription.instructions}</p>
                <p className="mt-2 text-muted">Once the transfer arrives, your subscription is marked paid.</p>
              </div>
            )}
            {subscription.contact && <p className="mt-3 text-[13px] text-muted">Questions about billing: <a className="font-semibold text-brand hover:underline" href={`mailto:${subscription.contact}`}>{subscription.contact}</a></p>}
          </>
        )}
      </Card>
    </>
  );
}
