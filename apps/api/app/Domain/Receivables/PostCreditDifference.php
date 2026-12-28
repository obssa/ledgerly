<?php

declare(strict_types=1);

namespace App\Domain\Receivables;

use App\Domain\Audit\AuditLogger;
use App\Domain\Ledger\EntryNumbers;
use App\Domain\Ledger\Money;
use App\Domain\Ledger\OpeningLock;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * The exchange difference of a credit applied before 169, when applying a credit across two rates booked none: the
 * payables and receivables check lists each one, and this posts it when someone with accounting.revalue asks (nothing is
 * posted unasked). Dated the day it was applied, or the first open day when that is in closed books (or on or before a
 * locked conversion date), so a reported period stays as reported. The application then names the entry (169 allows
 * that once, and only an entry made for it); un-applying it later reverses the entry with it. Audited.
 */
final class PostCreditDifference
{
    public function __construct(private readonly CurrentCompany $current, private readonly ApplyCredit $apply, private readonly AuditLogger $audit)
    {
    }

    /** The day the difference of a credit applied on $appliedOn is posted: that day, or the first open day after closed books or a locked opening. */
    public static function postsOn(string $appliedOn, ?string $closedUntil, ?string $openingUntil): string
    {
        $on = substr($appliedOn, 0, 10);
        foreach ([$closedUntil, $openingUntil] as $until) {
            if ($until !== null && $on <= $until) {
                $on = (new \DateTimeImmutable($until))->modify('+1 day')->format('Y-m-d');
            }
        }

        return $on;
    }

    /** @return array{closed_until: ?string, opening_until: ?string} what postsOn needs for the company */
    public static function bounds(string $companyId): array
    {
        $closed = DB::table('companies')->where('id', $companyId)->value('books_closed_until');

        return ['closed_until' => $closed === null ? null : substr((string) $closed, 0, 10), 'opening_until' => OpeningLock::until($companyId)];
    }

    /** @return array{application_id: string, entry: array{id: string, number: string}, date: string, exchange: string, amount: string, currency: string} */
    public function handle(string $applicationId, string $userId): array
    {
        return DB::transaction(function () use ($applicationId, $userId) {
            $company = $this->current->get();
            $companyId = (string) $company->getKey();
            // The id from the request is read only within the company (CLAUDE.md rule 4); row-level security holds it as well.
            $row = DB::table('credit_applications')->where(['company_id' => $companyId, 'id' => $applicationId])->first() ?? throw new NotFoundHttpException();
            $docs = Document::query()->whereIn('id', [$row->credit_note_id, $row->invoice_id])->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $credit = $docs[$row->credit_note_id] ?? throw new NotFoundHttpException();
            $target = $docs[$row->invoice_id] ?? throw new NotFoundHttpException();
            $row = DB::table('credit_applications')->where(['company_id' => $companyId, 'id' => $applicationId])->lockForUpdate()->first();

            if ($row->reversed_at !== null) {
                throw ValidationException::withMessages(['id' => ["{$credit->number} is no longer applied to {$target->number}: there is no difference to post."]]);
            }
            if ($row->fx_entry_id !== null) {
                $label = EntryNumbers::labelOf($companyId, (string) $row->fx_entry_id, (string) DB::table('journal_entries')->where(['company_id' => $companyId, 'id' => $row->fx_entry_id])->value('number'));
                throw ValidationException::withMessages(['id' => ["The exchange difference of applying {$credit->number} to {$target->number} is posted already: journal {$label}."]]);
            }

            $bounds = self::bounds($companyId);
            $on = self::postsOn((string) $row->applied_on, $bounds['closed_until'], $bounds['opening_until']);
            $amount = Money::of((string) $row->amount, (string) $credit->currency);
            // What each side moved, when the application keeps it (175; one applied before keeps none: the amount at its rate).
            $base = (string) $company->base_currency;
            $creditBase = $row->credit_base === null ? null : Money::of((string) $row->credit_base, $base);
            $owedBase = $row->owed_base === null ? null : Money::of((string) $row->owed_base, $base);
            $fx = $this->apply->difference($credit, $target, $amount, $applicationId, $on, $userId, $creditBase, $owedBase)
                ?? throw ValidationException::withMessages(['id' => ["{$credit->number} and {$target->number} give the same amount in {$company->base_currency}: there is no difference to post."]]);
            DB::table('credit_applications')->where(['company_id' => $companyId, 'id' => $applicationId])->update(['fx_entry_id' => $fx->getKey()]);

            $gap = ApplyCredit::gap($base, $amount, (string) $credit->fx_rate, (string) $target->fx_rate, $creditBase, $owedBase);
            $gain = $credit->type === 'credit_note' ? ! $gap->isNegative() : $gap->isNegative();
            $size = ($gap->isNegative() ? $gap->negated() : $gap)->toDecimalString();
            $label = EntryNumbers::labelOf($companyId, (string) $fx->getKey(), (string) $fx->number);
            $this->audit->record($companyId, 'exchange_difference_posted', $credit->type, $credit->getKey(), ['exchange_difference_entry' => null], [
                ($target->type === 'bill' ? 'bill' : 'invoice') => $target->number, 'applied' => $amount->toDecimalString(), 'currency' => $credit->currency,
                'applied_on' => substr((string) $row->applied_on, 0, 10), 'date' => $on, ($gain ? 'exchange_gain' : 'exchange_loss') => $size,
                'exchange_difference_entry' => $fx->number,
            ], userId: $userId);

            return ['application_id' => $applicationId, 'entry' => ['id' => (string) $fx->getKey(), 'number' => $label], 'date' => $on,
                'exchange' => $gain ? 'gain' : 'loss', 'amount' => $size, 'currency' => (string) $company->base_currency];
        });
    }
}
