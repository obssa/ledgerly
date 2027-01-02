---
title: Tracking
summary: Set up the branches, departments and projects you tag transactions with, so reports can show the results of each.
---

Tracking lets you see the results of each part of the business, not just the whole. Tag invoices, bills and other
transactions with a branch, a department or a project, and reports such as the profit and loss can then be cut by
each one: the Addis Ababa head office against the Hawassa branch, or the export season against the rest of the year.

## Three kinds of tracking

| Kind | What it is for | Examples |
| --- | --- | --- |
| **Branches and locations** | Shops, branches, sites | ADD Addis Ababa head office, HWS Hawassa branch |
| **Departments and classes** | Departments, lines of business | Roasting, Retail, Export |
| **Projects** | Jobs and contracts | EXP Export season |

Each one has a short **Code** and a **Name**. You choose the kinds you need: many companies use only locations.

> [!NOTE]
> The projects here are simple labels for reports. To follow a job's income, costs, budget and hours in detail, use the
> **Projects** section instead. See [Projects](guide:projects/projects).

## Before you start

- Accountants, owners and admins can add, rename and turn tracking on or off. Everyone else can see the list.
- Plan your codes first: short, clear codes (HQ, MRK, HWS) are easier to pick on a busy form.

## See your locations, classes and projects

Go to **Settings › Tracking**. The **Locations, classes and projects** card lists each kind with its codes and names.
One that is turned off is shown crossed out.

![The Tracking page with the company's locations, classes and projects and the Add form](shot:settings-tracking)

## Add one

1. Under **Add**, choose the **Kind**: **Branches and locations**, **Departments and classes** or **Projects**.
2. Type a **Code**, for example HWS.
3. Type the **Name**, for example Hawassa branch.
4. Click **Add**.

The page confirms that the code was added, and it appears in the list straight away.

> [!TIP]
> Each change on this page is saved as you make it: **Add**, **Turn on** and **Turn off** need no other save.

## Show them on your forms

Adding a location or class does not show it on documents by itself. To tag documents with them:

1. Go to **Settings › Forms**.
2. Set **Track classes** or **Track locations** to **On each line (usual)** or **One for the whole transaction**.
3. Click **Save form content**.

Invoices, bills, credit notes and the other forms then show a **Class** and **Location** column on each line (or
one field at the top, for the whole transaction). The document's page and its PDF show each line's class and location.
You can also answer this when you create the company: see [Set up your company](guide:getting-started/set-up-your-company#track-by-class-or-location). A new class or location
can also be added from the form itself. See [Forms and numbering](guide:settings/forms-and-numbering#track-classes-and-locations).

Bank deposits and journal entries need no setting to show them: their lines have a **Class**, a **Location** and a
**Project** column as soon as there is one to choose. To take a column off either form, untick it under
**Bank deposit and journal entry** in **Settings › Forms**. See [Forms and numbering](guide:settings/forms-and-numbering#columns-on-the-bank-deposit-and-journal-entry).

## Turn one off

When a branch closes or a project ends:

1. Find it in the list.
2. Click **Turn off**.

The page confirms **Turned off. Old entries keep it.** It is no longer offered on new documents, but everything already
tagged with it keeps the tag, so past reports do not change. Click **Turn on** to bring it back.

Tracking entries are never deleted, so your history always keeps its meaning.

## What it does to your books

Tracking does not change any amount or account. A tag is extra information on each line of the entry: the same sale
still credits Sales and debits Accounts receivable, now marked with its branch or project. That is why you can add
tracking at any time, but only documents tagged from then on are shown under it in reports.

## Report by location, class or project

Under **Reports**, open **Profit by location, class or project** (listed under **More**) to see income, costs and profit
side by side for each one. See [Running reports](guide:reports/running-reports).

## What is recorded

Every addition and change is recorded in the [audit log](guide:settings/audit-log).

## Related

- [Forms and numbering](guide:settings/forms-and-numbering)
- [Tags](guide:accounting/tags)
- [Projects](guide:projects/projects)
- [Running reports](guide:reports/running-reports)
