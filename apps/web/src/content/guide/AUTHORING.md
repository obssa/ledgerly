# Writing the Evenbooks user guide

The guide is served at `/guide` (no sign-in) and printed to `public/guide/evenbooks-user-guide.pdf`. It is written for
the people who use Evenbooks: business owners, accountants, bookkeepers and their staff, mostly in Ethiopia. They know
their business; many are not accountants. Every page must let a reader do the task without help.

## Files

```
src/content/guide/
  01-getting-started/
    _category.json        {"title": "Getting started", "summary": "One sentence.", "icon": "home"}
    01-welcome.md
    02-create-your-account.md
    shots.json            the screenshots this category's pages use (see below)
  02-settings/
  ...
```

- Folder and file names: two digits for order, then a short kebab-case slug. The slug is the page's address:
  `05-sales/03-invoices.md` is `/guide/sales/invoices`.
- `icon` is one of the app's icon names: home, sales, purchases, bank, inventory, projects, books, tax, reports,
  settings, payroll.
- After changing any file, run `node scripts/guide-bundle.mjs` from `apps/web` (it writes `src/content/guide-bundle.ts`).

## A page

```markdown
---
title: Create and send an invoice
summary: Bill a customer, send the invoice by email or WhatsApp, and see when it is paid.
---

One or two sentences: what this is and when you use it.

## Before you start

- What must exist first, with links: [add the customer](guide:sales/customers) …

## Create an invoice

1. Go to **Sales › Invoices** and click **New invoice**.
2. In **Customer**, choose the customer …
3. …

![The new invoice form with two lines filled in](shot:sales-invoice-new)

> [!TIP]
> Press <kbd>Ctrl</kbd> <kbd>K</kbd> anywhere and type "invoice" to jump straight to a new invoice.

## What happens in your books

…
```

Rules:

- **Frontmatter**: `title` (sentence case, a task or a thing: "Create and send an invoice", "Bank rules") and
  `summary` (one sentence, shown under the title and in search).
- **Headings**: `##` for sections, `###` below them. Never `#` (the title is the page's only h1). Sentence case.
- **Steps** are numbered lists, one action per step, in the order the screen shows them. Name every button, tab, field
  and menu exactly as the app labels it, in **bold**. A path through the menu: **Sales › Invoices**.
- **Screenshots**: `![caption](shot:NAME)`. The caption is shown under the image; write it as a full description
  ("The Bank rules list with three rules"). NAME must be in the category's `shots.json`. One screenshot per main
  screen of the page; do not screenshot every step.
- **Callouts**: a blockquote whose first line is `[!TIP]`, `[!NOTE]`, `[!IMPORTANT]` or `[!WARNING]`. Use WARNING only
  for things that cannot be undone or that change the books.
- **Links**: to another guide page `[text](guide:category-slug/page-slug)`, to a section `guide:sales/invoices#send-an-invoice`
  (the id is the heading in lower case, words joined by `-`). Never link outside the guide except to
  `https://app.evenbooks.net`.
- **Keys**: `<kbd>Ctrl</kbd> <kbd>K</kbd>`. Tables are fine for fields and their meaning (| Field | What to enter |).
- **Tone**: plain, warm and exact. Second person ("you"). Short sentences. No marketing. No other product's name,
  ever. English, Western digits, amounts as `ETB 12,500.00`, dates as `30 Nov 2026`.
- **Accuracy**: describe only what the app does. Read the page's code (`src/app/(app)/...`, its forms and actions) and,
  where rules matter, the API controller (`apps/api/app/Http/Controllers/...`). If a feature is limited (a role cannot,
  a period is locked, the demo cannot), say so. Explain what each action posts to the books where it posts something
  ("Approving the invoice debits Accounts receivable and credits Sales and VAT payable").
- Each page ends, where it helps, with `## Related` and two to four links.

## Screenshots: `shots.json`

An array; each entry is one screenshot, taken by `e2e/guide-shots.mjs` in the demo company's books (Abyssinia Coffee,
signed in as its owner, laptop 1440 × 900) and saved as `public/guide/shots/NAME.png`.

```json
[
  { "name": "sales-invoices-list", "path": "/invoices" },
  { "name": "sales-invoice-new", "path": "/invoices/new", "steps": [{ "click": "text=Add a line" }] },
  { "name": "sales-invoice-detail", "path": "/invoices", "steps": [{ "click": "main table tbody tr a >> nth=0" }] },
  { "name": "getting-started-sign-in", "path": "/sign-in", "who": "visitor" },
  { "name": "sales-customer-form", "path": "/customers/new", "clip": "main form" }
]
```

- `name`: unique across the whole guide; start with the category slug (`sales-…`, `banking-…`).
- `path`: a page of the app. Pages with an id: open the list and click its first row (`steps`).
- `who`: `owner` (default), `viewer` (may only look) or `visitor` (signed out).
- `steps` (optional, in order): `{ "click": selector }`, `{ "hover": selector }`, `{ "fill": [selector, "text"] }`,
  `{ "press": "Escape" }`, `{ "wait": 500 }`. Selectors are Playwright selectors (`text=…`, CSS, `>> nth=0`). Never
  submit a form or press a button that saves, approves, posts, deletes or sends: screenshots only look.
- `clip` (optional): a CSS selector to capture only that element (a form, a card, a menu). Default: the window.
- `full` (optional): `true` for the whole page height (long reports). Use rarely.

## The assistant: `src/content/assist`

The assistant (Help on every page) answers from this guide. Beside the guide's own text it uses three files, bundled
by `node scripts/assist-bundle.mjs` into `src/content/assist-bundle.ts` (run it after changing any of them, or a
`shots.json`):

- `questions/NN-chapter.json`: the ways people ask, by page and by section. `{ "sales/invoices": { "create-an-invoice":
  ["make an invoice", "bill a customer for work done", …], "": [ … ] } }`. The key is the section's anchor (level-2
  headings only); `""` is the page as a whole. Write them as people type: lower case, 2 to 12 words, the everyday
  wording first ("create a journal entry" for **Post a manual journal**), then other verbs, situations, problems,
  short forms and accountants' terms. Each must be answered by that section's own text.
- `synonyms.json`: other words for one thing (`["supplier", "vendor", "creditor"]`, the first stands for all), other
  spellings (`"p&l"`), other forms of a word (`"paid" → "pay"`). A word belongs to one group only.
- `routes.json`: which part of the guide each page of the app belongs to (`"/invoices/new":
  "sales/invoices#create-an-invoice"`; a tab is `"/banking?tab=transfer"`). It is how **On this page** and **Take me
  there** work.

When you add or rename a guide page or a level-2 heading: add or move its ways of asking (at least five for a section
that says how a thing is done). When you add a page to the app: add it to `routes.json`. `src/lib/assist/*.test.ts`
fails until both are done.

The search is measured on three sets in `src/lib/assist`: `everyday.json` (the plain way of asking for each main task;
the task must come first), `practice.json` (200 questions; the search's weights were set on these) and `heldout.json`
(200 more). **Never read `heldout.json` to write a way of asking, and never copy a question from it or from
`practice.json` into `questions/`**: a set that has been written towards no longer measures anything. When a measure
falls, improve the ways of asking in general (what would a person type for this section?) or the search itself.

### Guided tours: `src/content/assist/tours`

A tour points at the real fields and buttons of a page, one after the other, and says what each is for (**Show me** in
the assistant). One file a tour, listed in `tours/index.ts`:

```ts
export const newInvoice: Tour = {
  id: "new-invoice",                              // its file's name, and ?tour=new-invoice in a link
  title: "Create an invoice",                     // the task, as the guide calls it
  start: "/invoices/new",                         // the page it starts on
  section: "sales/invoices#create-an-invoice",    // the piece of the guide whose Show me button starts it
  may: "invoices.create",                         // the permission the task needs: offered only to roles that have it
  steps: [
    { title: "Create an invoice", text: "What the tour shows, and that nothing is saved until the person saves." },
    { target: "#contact_id", title: "Customer", needs: "choice", text: "…" },
    { target: "#currency", title: "Currency", optional: true, text: "…" },
    …
    { title: "That is an invoice", text: "What to do next." },
  ],
};
```

- `target` is a CSS selector for something the page already has: an id (`#issue_date`), a name
  (`button[name="intent"][value="post"]`), a card by its label (`section[aria-label="Totals"]`). Only where there is
  nothing to name it by, give the element a `data-assist="…"` name in the page and point at that.
- `title` is what the thing is called on the screen; `text` says what it is for in a sentence or two, as the guide
  would. Follow the page from top to bottom, so the page does not jump back and forth.
- `optional: true` for a field only some companies, roles or settings have: it is left out when it is not there.
- `needs: "choice"` when the rest of the page depends on a choice in a list (the customer); `needs: "press"` only for
  a button that shows more of the page and saves nothing. Such a button is named in the page: `data-assist="show-…"`
  for a button of the page, `menu-…` for a menu of a record's page (`menu-more`, and `menu-actions` on a phone: point
  at both, with a comma), `open-…` for a button that opens a pop-up window (`open-refund`: every `OpenAction` has
  one, from its pop-up's name). The tour goes on by itself once the person has done it. **A tour never waits for, and
  never presses, Save, Approve, Send or Delete.**
- The first step and the last have no target: the tour's opening words and its closing words.

A task done on one record's page (a credit note from its invoice) starts on the list and goes on to the record:

```ts
  start: "/invoices",
  steps: [
    { title: "Issue a credit note", text: "…" },
    { target: "section[aria-label=\"Invoices\"]", title: "Open the invoice", needs: "open", text: "Click the number of …" },
    { target: "[data-assist=\"menu-more\"], [data-assist=\"menu-actions\"]", on: "/invoices/*", title: "More", needs: "press", text: "…" },
    { target: "[data-menu] a[href$=\"/credit-note\"]", title: "Credit note", needs: "open", text: "…" },
    { target: "#issue_date", on: "/invoices/*/credit-note", title: "Credit note date", text: "…" },
    …
```

- `on` is the page a step is on, and the steps after it, until the next `on`: a path of the app with `*` for one
  record. The steps before the first `on` are on the tour's `start` page.
- `needs: "open"` on the step before: the person opens the page (clicks the record in the list, or a link), and the
  tour goes on when they are there. Say in the text which record will do ("a posted invoice").
- `unless: "<selector>"` on a menu's step leaves the step out when what the menu holds is already on the page (the
  button is the record's main button in one status and under **More** in another).
- **Show me** on the record's own page starts at the first step that is on that page.
- The browser test opens the records of the list in turn, up to six, and one that lets the tour through is enough.
  If the demo company has no such record at all, name the tour in `NO_RECORD` in `e2e/tours.mjs` with the reason; the
  test then stops at the record's page, says so in its report, and fails the day the demo company does have one.

A tour for something only owners and admins do (the team, the company's settings) has `may: "users.manage"` or
`"company.manage"`: the two names in `AssistantSetting::ADMIN_ONLY` on the API.

`src/lib/assist/tours.test.ts` says what a tour lacks (its page, its piece of the guide, its permission, its texts).
`e2e/tours.mjs` then plays every tour in a browser on the demo company, on a laptop and on a phone (CI job
"walkthrough", step "Every tour"), and fails when a target is not on the page: so a tour cannot go stale when a form
changes. Its report names each optional step it never saw; check that the demo company really has no such field.
When you add a tour, add it to the table in `12-help/06-the-assistant.md`.

### Saying what to do: `src/lib/assist/parse.ts`

What a person types is read in the browser by `understand` (`parse.ts`), into one of: a form to open filled in, a
report for a period, a list searched, a document by number, a tour, or the guide. The forms, reports and lists it
knows are in `intents.ts`; dates and periods are read by `when.ts`, in the company's calendar.

- Every way of saying a thing that the reader handles is a case in `parse.cases.json`: what was typed, the calendar,
  and what it must produce. When you teach the reader a new way of saying something, add its cases there.
- `said.heldout.json` is sealed: 160 things people say, written apart from the reader. Never open it and never write a
  case or a rule from it. `said.heldout.test.ts` gives only the score and counts by kind; it must stay at 80% read
  right or more, and at most 5% offering a wrong action. When it falls, write new sentences of your own in the same
  spirit, find what the reader gets wrong in them, and fix that.
- A form is filled through its own handlers, in the order a person fills it (`useAssistFill` in
  `components/FormDrafts.tsx`; the steps in `InvoiceForm.tsx` and `JournalForms.tsx`). Never set a form's state
  directly, and never write a total. `e2e/assist-fill.mjs` (CI job "walkthrough") compares forms filled by the
  assistant with the same forms filled by hand; when you change a form, it says whether the two still agree.
- A new form the assistant may fill needs: its entry in `intents.ts` (its permission, its page), its fields in
  `fieldsFor` (`handoff.ts`) or its own steps, `<AssistNotice>` on the form, and `preparedWithAssistant` after it is
  saved (`lib/assist/logged.ts`), with the kind added to `AssistEventController::SUBJECTS` on the API.

### Getting started: `src/lib/assist/gettingStarted.ts`

The list of first steps on a new company's Overview. Each step has a page, a tour and a fact read from the books
that says it is done; nothing about progress is stored. A new step needs its fact from data the Overview already
loads (`app/(app)/page.tsx`), or a reason good enough to ask for more. The steps a company may mark as not needed
are `SKIPPABLE`, the same list as `AssistantSetting::SKIPPABLE` on the API (a test compares them).
