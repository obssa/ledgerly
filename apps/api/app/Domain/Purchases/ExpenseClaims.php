<?php

declare(strict_types=1);

namespace App\Domain\Purchases;

use App\Domain\Audit\AuditLogger;
use App\Domain\Sales\Actions\InvoiceWorkflow;
use App\Domain\Sales\Actions\SaveInvoiceDraft;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Module 3: employee expense claims (083). What a member of staff paid for the company out of their own pocket becomes
 * an ordinary bill payable to them: the company's supplier record for that member (made the first time they claim),
 * each receipt a line at the amount paid, tax included. They submit it; someone else approves it with the usual bill
 * approval (never the claimant), and it is paid like any bill.
 *
 * 163: a line can also be mileage (kilometres) or a daily allowance (days), paid at the rate the company set
 * (ClaimRates) to the account set with it, without tax; the line keeps the rate it was paid at (claim_kind). The
 * claimant edits a draft claim until it is submitted.
 */
final class ExpenseClaims
{
    public function __construct(
        private readonly CurrentCompany $current,
        private readonly SaveInvoiceDraft $drafts,
        private readonly InvoiceWorkflow $workflow,
        private readonly AuditLogger $audit,
    ) {
    }

    /** The company's supplier record for this member, made the first time they claim. */
    public function payeeFor(User $user): Contact
    {
        $payee = Contact::query()->where('employee_user_id', $user->getKey())->first();
        if ($payee !== null) {
            return $payee;
        }
        $payee = new Contact(['name' => mb_substr((string) $user->name, 0, 200), 'is_vendor' => true, 'is_customer' => false, 'email' => $user->email]);
        $payee->forceFill(['id' => (string) Str::uuid7(), 'company_id' => $this->current->id(), 'employee_user_id' => $user->getKey()])->save();
        $this->audit->record($this->current->id(), 'staff_payee_created', 'contact', $payee->getKey(), null, ['name' => $payee->name], userId: $user->getKey());

        return $payee;
    }

    /**
     * @param array{issue_date: string, currency: string, notes?: ?string, lines: list<array{kind?: ?string, description: string, amount?: ?string, quantity?: ?string, account_id?: ?string, tax_rate_id?: ?string, project_id?: ?string}>} $data
     */
    public function claim(array $data, User $user): Document
    {
        return DB::transaction(function () use ($data, $user) {
            $payee = $this->payeeFor($user);
            [$lines, $kinds] = $this->lines($data);
            $claim = $this->drafts->handle([...$this->header($data), 'contact_id' => $payee->getKey(), 'lines' => $lines], null, $user->getKey(), newType: 'bill');
            $claim->forceFill(['claimed_by' => $user->getKey()])->save();
            $this->markKinds($claim, $kinds);
            $this->audit->record($this->current->id(), 'expense_claimed', 'bill', $claim->getKey(), null,
                ['claimant' => $user->name, 'total' => (string) $claim->total, 'lines' => count($data['lines'])], userId: $user->getKey());

            return $claim->refresh();
        });
    }

    /**
     * 163: the claimant changes their draft claim before submitting it: the same fields as a new claim, every line
     * worked out again (mileage and allowance at the rates in force now). Audited with what it was.
     *
     * @param array<string, mixed> $data as claim() takes it
     */
    public function update(Document $claim, array $data, User $user): Document
    {
        return DB::transaction(function () use ($claim, $data, $user) {
            $claim = Document::query()->lockForUpdate()->findOrFail($claim->getKey());
            if ($claim->status !== 'draft') {
                throw \Illuminate\Validation\ValidationException::withMessages(['lines' => ['Only a draft claim is changed: this one was submitted.']]);
            }
            $before = ['total' => (string) $claim->total, 'lines' => $claim->lines()->count()];
            [$lines, $kinds] = $this->lines($data);
            $saved = $this->drafts->handle([...$this->header($data), 'contact_id' => $claim->contact_id, 'lines' => $lines], $claim, $user->getKey());
            $this->markKinds($saved, $kinds);
            $this->audit->record($this->current->id(), 'expense_claim_edited', 'bill', $claim->getKey(), $before,
                ['total' => (string) $saved->total, 'lines' => count($data['lines'])], userId: $user->getKey());

            return $saved->refresh();
        });
    }

    /** @param array<string, mixed> $data @return array<string, mixed> */
    private function header(array $data): array
    {
        return ['issue_date' => $data['issue_date'], 'currency' => $data['currency'],
            'prices_include_tax' => true,   // a receipt's amount is what was paid, tax included
            'notes' => $data['notes'] ?? null];
    }

    /**
     * The draft's lines and, by line number, the kind of each that is mileage or an allowance. A receipt is one line at
     * what was paid; mileage and allowance are so many kilometres or days at the company's rate, to its account, untaxed,
     * and only in the company's own currency (the rate is in it).
     *
     * @param array<string, mixed> $data
     * @return array{0: list<array<string, string>>, 1: array<int, string>}
     */
    private function lines(array $data): array
    {
        $company = $this->current->get();
        $lines = [];
        $kinds = [];
        foreach (array_values($data['lines']) as $i => $l) {
            $kind = $l['kind'] ?? 'receipt';
            if ($kind === 'receipt') {
                if (! isset($l['amount'], $l['account_id'])) {
                    throw \Illuminate\Validation\ValidationException::withMessages(["lines.{$i}.amount" => ['A receipt says what was paid and what it was for.']]);
                }
                $lines[] = array_filter(['description' => $l['description'], 'quantity' => '1', 'unit_price' => (string) $l['amount'], 'account_id' => $l['account_id'],
                    'tax_rate_id' => $l['tax_rate_id'] ?? null, 'project_id' => $l['project_id'] ?? null], fn ($v) => $v !== null);
                continue;
            }
            if ($data['currency'] !== $company->base_currency) {
                throw \Illuminate\Validation\ValidationException::withMessages(["lines.{$i}.kind" => [ClaimRates::KINDS[$kind]['label'] . " is paid in {$company->base_currency}: claim it on its own claim in {$company->base_currency}."]]);
            }
            if (! isset($l['quantity'])) {
                throw \Illuminate\Validation\ValidationException::withMessages(["lines.{$i}.quantity" => [$kind === 'mileage' ? 'How many kilometres?' : 'How many days?']]);
            }
            $paid = ClaimRates::line($company, $kind, (string) $l['quantity'], "lines.{$i}.kind");
            $lines[] = array_filter(['description' => $l['description'], 'quantity' => $paid['quantity'], 'unit_price' => $paid['unit_price'],
                'account_id' => $paid['account_id'], 'project_id' => $l['project_id'] ?? null], fn ($v) => $v !== null);
            $kinds[$i + 1] = $kind;
        }

        return [$lines, $kinds];
    }

    /** Marks the mileage and allowance lines, once the claim names its claimant (the database checks it, 163). @param array<int, string> $kinds */
    private function markKinds(Document $claim, array $kinds): void
    {
        foreach ($kinds as $lineNo => $kind) {
            DB::table('document_lines')->where(['company_id' => $claim->company_id, 'document_id' => $claim->getKey(), 'line_no' => $lineNo])
                ->update(['claim_kind' => $kind]);
        }
    }

    /** The claimant sends their draft claim for approval. */
    public function submit(Document $claim, User $user): Document
    {
        return $this->workflow->submitForApproval($claim, $user->getKey());
    }
}
