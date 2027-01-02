---
title: Projects
summary: Set up a job, contract or grant, tag income and costs with it, and see what it earns against its budget, bill it in milestones and report to a donor.
---

A project is any piece of work whose profit you want to see on its own: a catering contract, an export season, a
building job, a donor-funded programme. You tag invoice, bill and expense lines with the project, and Evenbooks reads
its income, costs and profit straight from the ledger.

The demo company has one project, **EXP Export season**.

## Before you start

- Seeing projects and their profit is open to the owner, admins, accountants, bookkeepers, approvers and viewers.
- Adding and editing projects, milestones and grants, and billing them, needs the **owner**, an **admin** or an
  **accountant**.
- To bill a project, [add its customer](guide:sales/customers) first.

## Add a project

1. Go to **Projects › Projects** and click **New project**.
2. Fill in the fields below. **Code**, **Name**, **Status** and **Billed** are required.
3. Click **Add project**.

The project's page opens. From now on it appears in the **Project** column of invoice, bill, expense and journal lines.

![The New project form](shot:projects-new)

| Field | What to enter |
| --- | --- |
| **Code** | Short and unique, such as *P-014*: letters, digits, dot, dash or underscore, up to 20. It never changes. |
| **Name** | What you call the work, such as *Sheger Grand Hotel refit*. |
| **Customer** | Who you bill, or **None (internal)** for your own work. |
| **Status** | **Active**, **On hold**, **Completed** or **Cancelled**. |
| **Billed** | **Fixed fee**, **Time and materials**, or **Not billed (internal)**. |
| **Starts** and **Ends** | The planned dates. The end cannot be before the start. Optional. |
| **Contract value** | The agreed price for the whole job. Optional. |
| **Income budget** and **Cost budget** | What you expect it to earn and cost. Optional. |
| **Hourly rate** | The rate for hours logged without a rate of their own. |
| **Notes** | Anything your team should know. |

## The projects list

**Projects › Projects** lists every project with its **Customer**, **Status**, **Contract** value, **Income**,
**Costs** and **Profit** to date. Active and on-hold projects come first. A loss shows in red.

![The Projects list with the demo company's Export season](shot:projects-list)

## Tag income and costs with a project

A project's figures come only from lines tagged with it.

1. On an invoice, credit note, cash sale, bill, supplier credit or expense, find the line.
2. In its **Project** column, choose the project.
3. Save the document as usual.

Posting carries the tag to the ledger. Income accounts tagged with the project count as its income, and expense
accounts as its costs. You can also send stock to a project from a warehouse: see
[Issue materials to a project](guide:inventory/warehouses-and-stock-on-hand#issue-materials-to-a-project).

> [!TIP]
> Tag every cost, including small expenses. A project's profit is only as complete as the lines tagged with it.

## A project's page

Open a project from the list. Its tabs:

- **Overview**: **Income**, **Costs** and **Profit**, then **Contract value**, **Income budget** and **Cost budget**
  with the share used so far (red when over 100%). **By account** lists every account the project touched; click one
  to see its lines in the general ledger. Click **Period** to choose a period, or **All time**.
- **Transactions**: every document tagged with it, with the amount on this project.
- **Milestones**: shown for fixed-fee projects (see below).
- **Time**: the hours logged and what is waiting to be billed. See [Timesheets](guide:projects/timesheets).
- **Grant**: if a donor funds it (see below).
- **Edit**: change its details, status and budget. The code stays.

![A project's Overview tab with its income, costs, profit and budget](shot:projects-detail)

## Bill a fixed fee in milestones

Split a contract into the stages you invoice: a deposit, foundations, handover.

1. Open the project and its **Milestones** tab.
2. In **Milestone**, describe the stage, such as *Foundations complete*.
3. Type the **Amount**, or, if the project has a contract value, a share in **or % of contract**.
4. Set the **Due** date if you like.
5. Click **Add milestone**.

The tab shows how much is scheduled of the contract value. When a stage is done:

1. On its row, check the invoice date and choose the income account.
2. Click **Bill**.

Evenbooks makes a draft invoice to the project's customer, tagged with the project, and opens it. Check it and post it
as usual. The milestone's **Billing** then shows **On a draft invoice**, **Invoiced** once posted, and **Paid** when
the customer pays.

![The Milestones tab of a fixed-fee project](shot:projects-milestones)

> [!NOTE]
> A milestone on an invoice cannot be changed or removed. Void the invoice to make it **Planned** again. Only planned
> milestones show **Bill** and **Remove**, and **Bill** needs the project to have a customer.

## Fund a project with a grant

For a programme paid for by a donor, set the project up as a grant.

1. Open the project and its **Grant** tab.
2. Choose the **Donor** from your customers.
3. Type the **Award**, the total the donor has committed, and the **Donor's reference** if any.
4. Leave **Restricted** ticked if costs may be spent only on the budget lines.
5. In the table, choose an expense account for each **Budget line** and type its **Budget**. Four empty rows are
   offered; save to get more.
6. Click **Set up as a grant**.

> [!IMPORTANT]
> On a restricted grant, a cost tagged with the project can post only to one of its budget lines. Posting to any other
> expense account is refused with a message naming the grant. Tag that cost to another project, or add the account as
> a budget line.

Click **Donor report** on the Grant tab for what the donor wants to see: the **Award**, **Received to date**, **Spent to
date**, **Funds held** and **Still to come**, then **Budget against actual** line by line (marked **Over budget** where
it is), and anything **Spent outside the budget**. Click **Period** to choose the period, and print it.

## Change a project's status

1. Open the project and its **Edit** tab.
2. Change **Status**.
3. Click **Save changes**.

A **Completed** or **Cancelled** project takes no new lines; what is already tagged stays. To use it again, set it back
to **Active** first: a completed or cancelled project cannot go straight to on hold.

## What happens in your books

Adding a project posts nothing. The tags travel with each posted line, so the general ledger and the **Profit by
location, class or project** report can show a project on its own. Billing a milestone or hours makes a draft invoice
and posts nothing until you post it. Then it posts like any invoice: **Accounts receivable** is debited and the income
account you chose is credited, tagged with the project.

## Related

- [Timesheets](guide:projects/timesheets)
- [Tracking](guide:settings/tracking)
- [Create and send an invoice](guide:sales/invoices)
- [Budgets](guide:accounting/budgets)
