<?php

/*
| State machines: machine => from state => states it may move to. '' = "may be created as".
| A state that is not a key (or has an empty list) is final.
|
| The database enforces the same list (database/schema/006_state_machines.sql); Tests\Unit\StateMachineTest
| fails if the two ever differ. Change both in one commit, with a migration for the database side.
*/

return [
    // Subscription (organisations.status). suspended and cancelled are read-only.
    'subscription' => [
        '' => ['trial'],
        'trial' => ['active', 'suspended', 'cancelled'],
        'active' => ['past_due', 'cancelled'],
        'past_due' => ['active', 'suspended', 'cancelled'],
        'suspended' => ['active', 'cancelled'],
    ],

    // Company
    'company' => [
        '' => ['setting_up'],
        'setting_up' => ['live'],
        'live' => ['archived'],
        'archived' => ['live'],
    ],

    // User membership
    'membership' => [
        '' => ['invited', 'active'],
        'invited' => ['active', 'deactivated'],
        'active' => ['deactivated'],
        'deactivated' => ['active'],
    ],

    // Fiscal year
    'fiscal_year' => [
        '' => ['open'],
        'open' => ['closing'],
        'closing' => ['open', 'closed'],
        'closed' => ['reopened'],
        'reopened' => ['closed'],
    ],

    // Journal entry. A posted entry is never changed. Reversing or voiding marks it reversed; an edit marks it replaced,
    // with the entry that cancels it (written replaced) and the entry that takes its place under its number (142).
    'journal_entry' => [
        '' => ['posted', 'replaced'],
        'posted' => ['reversed', 'replaced'],
    ],

    // Manual journal waiting for approval (journal_requests, 033 and 130): decided once. An edit of a posted journal
    // above the approval limit waits here too.
    'journal_request' => [
        '' => ['pending'],
        'pending' => ['approved', 'rejected', 'withdrawn'],
    ],

    // Invoice, bill, credit note, supplier credit, cash sale. part_paid and paid follow amount_due.
    'invoice' => [
        '' => ['draft'],
        'draft' => ['awaiting_approval', 'posted', 'void'],
        'awaiting_approval' => ['posted', 'draft'],
        'posted' => ['part_paid', 'paid', 'void'],
        'part_paid' => ['paid', 'posted'],
        'paid' => ['part_paid', 'posted'],
    ],

    // Quote, sales order, purchase order
    'quote' => [
        '' => ['draft'],
        'draft' => ['sent', 'accepted', 'void'],
        'sent' => ['accepted', 'declined', 'expired', 'void'],
        'expired' => ['sent'],
        'accepted' => ['converted', 'void'],   // a confirmed order or an accepted quote can still be cancelled (056)
    ],

    // Payment
    'payment' => [
        '' => ['posted'],
        'posted' => ['reversed'],
    ],

    // E-invoice submission. cleared is final: a cleared invoice is corrected by credit note.
    'einvoice' => [
        '' => ['queued'],
        'queued' => ['submitted', 'cleared', 'rejected', 'failed'],
        'submitted' => ['cleared', 'rejected', 'failed'],
        'failed' => ['queued', 'submitted', 'cleared', 'rejected'],
        'rejected' => ['queued'],
    ],

    // Bank statement line
    'bank_transaction' => [
        '' => ['imported'],
        'imported' => ['matched', 'categorised', 'excluded'],
        'matched' => ['imported', 'reconciled'],
        'categorised' => ['imported', 'reconciled'],
        'excluded' => ['imported'],
        'reconciled' => ['matched', 'categorised', 'imported'],   // imported: its entry was edited or reversed after a warning (150)
    ],

    // Project (102). A finished project is reopened to active before anything else.
    'project' => [
        '' => ['active', 'on_hold', 'completed', 'cancelled'],
        'active' => ['on_hold', 'completed', 'cancelled'],
        'on_hold' => ['active', 'completed', 'cancelled'],
        'completed' => ['active'],
        'cancelled' => ['active'],
    ],

    // Lease (102). ended is final.
    'lease' => [
        '' => ['active'],
        'active' => ['ended'],
    ],

    // Bank deposit (131). Voided, or replaced by its edit (the next version under its number); both are final.
    'bank_deposit' => [
        '' => ['posted'],
        'posted' => ['voided', 'replaced'],
    ],

    // Transfer between accounts (148). Voided, or replaced by its edit (the next version under its number); both are final.
    'transfer' => [
        '' => ['posted'],
        'posted' => ['voided', 'replaced'],
    ],

    // Purchase requisition (084, 132): a draft its requester completes, then asked for, decided by someone else, ordered.
    'purchase_requisition' => [
        '' => ['draft', 'requested'],
        'draft' => ['requested', 'withdrawn'],
        'requested' => ['approved', 'rejected', 'withdrawn'],
        'approved' => ['ordered'],
    ],

    // Scheduled supplier payment (103). Confirmed once (paid) or cancelled; both are final.
    'scheduled_payment' => [
        '' => ['scheduled'],
        'scheduled' => ['paid', 'cancelled'],
    ],

    // Report an issue (127). Staff move it in progress, fixed or declined; its reporter confirms, closes, reopens or withdraws.
    'issue_report' => [
        '' => ['new'],
        'new' => ['in_progress', 'fixed', 'declined', 'withdrawn'],
        'in_progress' => ['fixed', 'declined'],
        'fixed' => ['in_progress', 'confirmed', 'reopened'],
        'declined' => ['closed', 'reopened'],
        'reopened' => ['in_progress', 'fixed', 'declined'],
    ],
];
