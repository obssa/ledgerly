<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Inventory\DocumentStock;
use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\Actions\ApproveInvoice;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Models\Company;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * "What will this do to my books?" (the assistant, step 11): the journal a saved draft would post if it were approved
 * now, from the same code approval runs (ApproveInvoice::journalDraftFor and DocumentStock::onPosting), inside a
 * savepoint that is always rolled back, so nothing it touched is kept: no stock move, no number, no entry. The
 * ledger itself is never written (PostingService is not called), so the checks only posting makes (a locked period,
 * a filed tax return, a reconciled account) are made when the person approves.
 *
 * On a sale, the cost of the goods is the stock's average cost today: an estimate, because other stock may move before
 * the draft is approved. A draft that could not be approved now says why, in the words approval would use.
 */
final class PostingPreview
{
    /** The kinds of document a preview is for. */
    public const KINDS = ['invoice', 'credit_note', 'bill', 'vendor_credit', 'expense', 'sales_receipt'];

    /** Sales whose cost of goods is worked out at posting, so known now only as an estimate. */
    private const COSTED_AT_POSTING = ['invoice', 'sales_receipt', 'credit_note'];

    public function __construct(private readonly ApproveInvoice $approve, private readonly DocumentStock $stock)
    {
    }

    /**
     * @return array{ready: bool, problem: ?string, currency: string, document_currency: string, fx_rate: string, lines: list<array<string, mixed>>, debit: string, credit: string, estimate: bool}
     */
    public function of(Company $company, Document $doc, ?string $userId): array
    {
        $base = (string) $company->base_currency;
        $out = ['ready' => true, 'problem' => null, 'currency' => $base, 'document_currency' => (string) $doc->currency, 'fx_rate' => (string) $doc->fx_rate,
            'lines' => [], 'debit' => '0.00', 'credit' => '0.00', 'estimate' => false];
        $drafted = [];
        $built = 0;
        // A draft with nothing on it yet posts nothing: the entry builder refuses a line of no amount.
        if ($doc->load('lines')->lines->isEmpty() || bccomp((string) $doc->total, '0', 2) === 0) {
            return [...$out, 'ready' => false, 'problem' => 'There is nothing on it to post yet: add a line with an amount.'];
        }
        // A draft saved without a number takes the next one only when it is approved; the preview never takes one, so the
        // entry is drafted under a stand-in that is not kept.
        $number = $doc->number;
        $doc->number ??= '(given on approval)';
        DB::beginTransaction();
        try {
            $draft = $this->approve->journalDraftFor($doc->load('lines'));
            $built = count($draft->lines());
            $this->stock->onPosting($doc, $draft, $company, $userId);
            $draft->assertBalanced();
            $drafted = $draft->lines();
        } catch (ValidationException $e) {
            $out['ready'] = false;
            $out['problem'] = (string) collect($e->errors())->flatten()->first();
        } catch (LedgerException $e) {
            $out['ready'] = false;
            $out['problem'] = $e->getMessage();
        } finally {
            DB::rollBack();
            $doc->number = $number;
        }
        if (! $out['ready']) {
            return $out;
        }

        $accounts = Account::query()->whereIn('id', array_values(array_unique(array_map(fn ($l) => $l->accountId, $drafted))))
            ->get(['id', 'code', 'name', 'type', 'subtype', 'system_key'])->keyBy(fn (Account $a) => (string) $a->getKey());
        $debit = \Brick\Math\BigDecimal::zero();
        $credit = \Brick\Math\BigDecimal::zero();
        foreach ($drafted as $i => $l) {
            $a = $accounts[$l->accountId] ?? null;
            $estimate = $i >= $built && in_array($doc->type, self::COSTED_AT_POSTING, true);
            $out['estimate'] = $out['estimate'] || $estimate;
            $debit = $debit->plus($l->debit->toDecimalString());
            $credit = $credit->plus($l->credit->toDecimalString());
            $out['lines'][] = [
                'account' => $a === null ? null : ['id' => (string) $a->getKey(), 'code' => $a->code, 'name' => $a->name, 'type' => $a->type, 'subtype' => $a->subtype, 'system_key' => $a->system_key],
                'debit' => $l->debit->toDecimalString(), 'credit' => $l->credit->toDecimalString(),
                'description' => $l->description, 'estimate' => $estimate,
            ];
        }
        $out['debit'] = (string) $debit->toScale(2);
        $out['credit'] = (string) $credit->toScale(2);

        return $out;
    }
}
