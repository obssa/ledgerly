---
title: Audit log
summary: Every change, posting, void, approval and export in the company, with who did it, when, what changed and why.
---

The audit log is the company's permanent record of what happened in its books: every document created, posted, edited
or voided, every approval, every change to settings and the team, every export. For each one it shows who did it, when,
the values before and after, and the reason when one was given. Entries can only be added, never changed or removed.

Use it to answer "who changed this invoice?", to check what a new team member has done, or to show an auditor that the
books have not been tampered with.

## Before you start

- **Owners**, **admins** and **accountants** can see the audit log. A custom role can be given **See the audit log**
  (see [Team and roles](guide:settings/team-and-roles#custom-roles)).
- No one can edit or delete an entry, not even an owner.

## Open the audit log

1. Point at **Settings** at the foot of the main menu.
2. Click **Audit log**.

The newest entries are at the top, 100 at a time. Click **Older** at the foot of the page for the next 100.

![The audit log with the integrity check and the latest entries](shot:settings-audit-log)

## Read an entry

| Column | What it shows |
| --- | --- |
| **When** | The date and time, to the second, in the company's time zone. |
| **Who** | The person who did it. Point at the name to see the internet address it came from. **Evenbooks** means the system did it, for example a scheduled job. |
| **What** | The action, for example **Created**, **Updated**, **Period closed**, **Member invited** or **Company exported**. |
| **Record** | The kind of record, for example invoice, company or membership. **history** beside it shows every entry for that one record. |
| **Changes** | Each field that changed, with its old value crossed out, an arrow, and the new value. A new record shows only its values. |
| **Why** | The reason given, for example when a closed period was reopened or a posted document edited. This column appears only when an entry on the page has a reason. |

For example, when the owner changes the company's phone number, the log shows **Updated**, the record **company**, and
under **Changes**: Phone: +251 11 661 0000 → +251 11 661 0001, with the old number crossed out.

## Find what you are looking for

1. Click **Period** and choose one in **Report period**, for example **This month** or **Last quarter**, or **Custom** to type your own
   dates. The default is **All dates**.
2. Click **Who and what**. In **Who**, choose a person, or leave **Everyone**.
3. In **What**, choose an action, or leave **Everything**.
4. Click **Run report**.

To see everything that happened to one record (one invoice, one customer, the company settings), click **history**
beside it in the **Record** column.

> [!TIP]
> To see only the edits, voids and credit notes of documents, use the **Changes** report under **Reports** instead. It
> lists just the corrections, with links to each document.

### Find words in the records

Click **Filter** and type in **Words in the record (reason, before, after, document number)**: the entries whose
reason, old or new values or document number hold the words, in capitals or not. For example, **INV-0012** finds every
entry about that invoice, and **rent** the entries whose reason or values mention rent. The words show as a chip above
the log; click its **×** to take them away.

## Check that nothing was altered

Each entry carries a fingerprint of the one before it, so the entries form a chain. Changing or removing any entry would
break the chain from that point on.

1. In the **Integrity** card, click **Check the chain**.
2. Read the result beside the button:
   - **Intact: all** *n* **entries as written**: nothing has been changed or removed.
   - **Broken at entry** *n*: the chain does not match from that entry, so entries from there on may have been altered.
     Tell the company's owner straight away.

![The Integrity card after checking the chain, showing every entry intact](shot:settings-audit-integrity)

## Download or print the log

At the top right of the page:

- **Export**, then **Download CSV** or **Download Excel**: the entries for the period, person and action you chose, including the
  internet address of each.
- **Print**: the entries shown, ready to print or save.

Every download and print of a report, this one included, is itself recorded in the audit log as **Report exported**.

## What is recorded

Among other things, the audit log records:

- documents created, saved as draft, posted, edited after posting, approved, voided and credited;
- payments, reconciliations, journal entries and their reversals;
- the company being created, and every change to its settings, logo, terms, numbering and tracking;
- closing and reopening periods, with the reason;
- invitations, role changes, deactivations and reactivations;
- downloads of all company data.

## Related

- [Team and roles](guide:settings/team-and-roles)
- [Close the books](guide:accounting/close-the-books)
- [Ledger reports](guide:reports/ledger-reports)
