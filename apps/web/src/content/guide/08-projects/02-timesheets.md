---
title: Timesheets
summary: Log the hours you work on each project, see everyone's hours, and turn billable hours into an invoice.
---

Timesheets record the hours people spend on projects: who worked, on which day, for how long, and whether the customer
pays for it. Billable hours wait on the project until you bill them on an invoice, one line per entry.

## Before you start

- Hours are logged against an active [project](guide:projects/projects). A completed or cancelled project takes no
  new hours.
- Logging your own hours is open to the owner, admins, accountants, bookkeepers, sales, purchasing and approver roles.
  Viewers cannot log hours.
- The **owner**, **admins** and **accountants** manage projects: they see everyone's hours and bill them. Everyone else
  sees only their own.

## Log hours

1. Go to **Projects › Timesheets**.
2. Under **Log hours**, choose the **Project**.
3. Set the **Day** you worked. It cannot be in the future.
4. Type the **Hours**, such as *2.5*.
5. If these hours have a rate of their own, type it in **Rate**. Leave it empty to use the project's hourly rate.
6. Untick **Billable** if the customer does not pay for this time, such as internal meetings.
7. Describe the work in **What was done**.
8. Click **Log hours**.

Evenbooks confirms the hours and the project's code, and the entry appears in the list below.

![The Timesheets page with the Log hours form and the list of hours](shot:projects-timesheets)

| Field | What to enter |
| --- | --- |
| **Project** | An active project. |
| **Day** | The day the work was done, up to today. |
| **Hours** | More than 0 and at most 24, to two decimals. A comma for the decimal is accepted. |
| **Rate** | The price of one hour for this entry. Optional: empty uses the project's **Hourly rate**. |
| **Billable** | Ticked: the hours wait to be billed. Unticked: they count as time spent but are never billed. |
| **What was done** | A short note. When billed, the invoice line reads the day, the person's name and this note. |

> [!TIP]
> Open a project's **Time** tab and click **The hours, one by one** to land on Timesheets with that project already
> chosen in the form and the filter.

## Find hours

The list is titled **My hours**, or **Everyone's hours** if you manage projects. Each row shows the **Day**,
**Project**, **Who**, **What**, **Hours**, **Rate** (*project's* when the entry has none) and **Billing**.

To narrow the list:

1. Click **Period** and choose one in **Report period**.
2. Click **Project** and choose one project, or **All**.
3. Click **Show**.

The **Total** row adds up the hours shown.

**Billing** tells you where each entry stands:

| Billing | Meaning |
| --- | --- |
| **To bill** | Billable and not yet on an invoice. |
| **Not billable** | Logged as time spent, never billed. |
| **Billed** | On an invoice, with its number. Click it to open the invoice. |

## Change or remove hours

An entry not yet billed has **Edit** and **Remove** beside it. You can change or remove your own hours; managers can
change or remove anyone's.

To change an entry, for example hours logged on the wrong project or day:

1. Click **Edit** on its row. The form opens under the row with the entry's details.
2. Change the **Project**, **Day**, **Hours**, **Rate**, **Billable** or **What was done**. The project must be
   active.
3. Click **Save**.

The entry stays logged for the person it was logged for, even when a manager changes it. **Close** hides the form.
Every change is kept in the [audit log](guide:settings/audit-log).

To delete an entry, click **Remove**.

> [!NOTE]
> Billed hours are fixed. To change them, void the invoice they are on: the hours become **To bill** again.

## Bill the hours

When it is time to invoice the customer for the hours:

1. Go to **Projects › Projects** and open the project.
2. Open the **Time** tab. It shows **Hours logged**, **Billable, not billed**, **Their value** and the project's
   **Hourly rate**.
3. Set the **Invoice date**.
4. To bill only the hours up to a day, set **Hours up to**. Leave it empty to bill them all.
5. Choose the **Income account** the hours are sold to, such as service income.
6. Click **Bill the hours**.

Evenbooks makes a draft invoice to the project's customer, in your company's currency, with one line per entry: the
day, who worked and what was done, the hours at their rate (or the project's), each tagged with the project. It opens
the invoice for you. Check it, add anything else, and post it as usual.

![A project's Time tab with its hours logged and those waiting to be billed](shot:projects-project-time)

> [!IMPORTANT]
> **Bill the hours** appears only when the project has a customer and there are billable hours not yet billed, and
> only to the owner, admins and accountants. If some hours have no rate and the project has none, Evenbooks warns you:
> give the project an **Hourly rate** on its **Edit** tab before billing.

## What happens in your books

- **Logging hours** posts nothing. Hours are a record of time, not a cost: the cost of the people's pay reaches the
  books through your bills, expenses and journals.
- **Billing hours** makes a draft invoice, which posts nothing until you post it.
- **Posting that invoice** debits **Accounts receivable** and credits the income account you chose, tagged with the
  project, so the hours count in the project's income and profit.
- **Voiding the invoice** reverses its entry and frees the hours to be billed again.

## Related

- [Projects](guide:projects/projects)
- [Create and send an invoice](guide:sales/invoices)
- [Team and roles](guide:settings/team-and-roles)
