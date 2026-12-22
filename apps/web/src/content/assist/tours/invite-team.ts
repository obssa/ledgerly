import type { Tour } from "@/lib/assist/tours";

export const inviteTeam: Tour = {
  id: "invite-team",
  title: "Invite someone to your team",
  start: "/settings/team",
  section: "settings/team-and-roles#invite-someone",
  may: "users.manage",
  steps: [
    { title: "Invite someone to your team", text: "Everyone who works in your books has their own account and a role that decides what they can see and do. This tour points at the invitation form and at the list of people. You do the typing. Nothing is sent until you press Send invitation yourself." },
    { target: "#email", title: "Email", text: "The person's own email address, one they can open. The invitation is sent there." },
    { target: "#name", title: "Name", text: "Their name. It is needed only for someone new to Evenbooks: someone who already has an account keeps their own name." },
    { target: "#role", title: "Role", text: "What they may see and do. An accountant keeps all the books. A bookkeeper makes day-to-day entries but cannot post invoices or bills. Sales and purchasing write drafts, an approver posts them, a viewer only looks. Choose custom to tick each permission yourself." },
    { target: "section[aria-label=\"Invite someone\"] fieldset", title: "What they may do", optional: true, text: "Shown for the custom role. Tick each permission the person needs, grouped by area. Managing people, changing company settings and reopening closed periods stay with owners and admins." },
    { target: "section[aria-label=\"Invite someone\"] button[type=\"submit\"]", title: "Send invitation", text: "Press this yourself. They get an email with a link that works once, for 7 days, and show in the list below as invited until they accept." },
    { target: "section[aria-label=\"People\"]", title: "The people list", text: "Everyone in the company, with their role and status. To change a role, choose the new one on the person's row and press Change role. Send again, Withdraw and Deactivate are on the row too." },
    { title: "That is an invitation", text: "When they accept, their status becomes active. Deactivate people the day they leave: everything they did stays in the books and the audit log under their name. Press Help at any time to ask how." },
  ],
};
