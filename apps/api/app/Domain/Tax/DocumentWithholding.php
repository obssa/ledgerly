<?php

declare(strict_types=1);

namespace App\Domain\Tax;

use App\Domain\Ledger\LineTax;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Purchases\LineAccounts;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\DocumentWithholdingLine;
use App\Domain\Ledger\Rounding;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Http\Requests\SaveInvoiceRequest;
use Brick\Math\BigDecimal;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Withholding tax on a document paid on the spot (172). Withholding is taken when a bill is paid (Pay bills) and when a
 * customer pays an invoice (Receive payment); an expense and a cash sale are paid at once, so it is kept on them:
 *
 *   Expense:   the tax withheld from the supplier, owed to the tax authority (withholding payable); the supplier is
 *              paid the rest from the paying account.
 *   Cash sale: the tax the customer withheld, claimed back from the authority against profit tax (withholding
 *              receivable); the money account takes what came in. The sale's total does not change.
 *
 * 179: it is entered as lines, one for each tax withheld: the withholding tax (one of the company's, or none named),
 * what it was worked out on and the amount. The lines add up to the document's `withholding`, which is what posts, to
 * the same two accounts as before. The whole amount sent alone (`withholding`) is still taken, as one line with no tax
 * named.
 *
 * 180: a bill and an invoice carry it too, entered the same way, on the document's date:
 *
 *   Bill:      the tax withheld from the supplier goes to withholding payable; accounts payable, and what is due on
 *              the bill, are the rest.
 *   Invoice:   the tax the customer will withhold goes to withholding receivable; accounts receivable, and what is
 *              due on the invoice, are the rest.
 *   A credit note or a supplier credit gives back what its original withheld, in proportion to what it credits: worked
 *   out here from the original's lines, never typed. It is left out (`reverse_withholding` false) when the tax was
 *   already paid over and the certificate stands.
 *
 * Tax withheld on a payment (Pay bills, Receive payment) stays, for a company that withholds only when it pays.
 *
 * It may also be typed as a line of the bill or the expense (2 Jan 2027): withholding payable, below zero. That line is
 * the same tax withheld, so it is kept as one of these, under the line's own description (fromLines()).
 *
 * The database keeps the same rules (never below zero, less than the total, none from an exempt supplier, the lines add
 * up, a withholding tax of the company); here they are said in words first. The amount is the person's, from the
 * certificate: the country pack only suggests it (WithholdingAdvice).
 */
final class DocumentWithholding
{
    /** Paid on the spot: nothing is due on one once it is posted (021, 070). */
    public const SPOT = ['expense', 'sales_receipt'];

    /** 180: owed: what is due is the total less the tax withheld. */
    public const OWED = ['bill', 'invoice'];

    /** 180: a credit gives back what its original withheld, in proportion. */
    public const CREDITS = ['credit_note', 'vendor_credit'];

    /** Every document that carries withholding (the database's list, 180). */
    public const TYPES = ['expense', 'sales_receipt', 'bill', 'invoice', 'credit_note', 'vendor_credit'];

    /** The supplier's side: withheld by the company, owed to the tax authority. The rest is the customer's side. */
    private const PAYABLE = ['expense', 'bill', 'vendor_credit'];

    /** The documents whose lines may hold tax withheld from the supplier, typed below zero on withholding payable. */
    public const TYPED = ['bill', 'expense'];

    /** What a line with no tax named is called: an amount typed before lines were kept, or at a rate not listed. */
    public const PLAIN = 'Tax withheld';

    public const MAX_LINES = 10;

    /**
     * What an expense, a cash sale, a bill or an invoice may send: `withholdings`, a line for each tax withheld; or
     * `withholding`, the whole amount with no tax named; and the number of the certificate. A credit sends only
     * `reverse_withholding`: whether it gives back what its original withheld.
     *
     * @return array<string, list<mixed>>
     */
    public static function rules(): array
    {
        return [
            'withholding' => ['nullable', 'decimal:0,2', 'min:0'],
            'withholding_certificate' => ['nullable', 'string', 'max:60'],
            'withholdings' => ['nullable', 'array', 'max:' . self::MAX_LINES],
            // One of the company's withholding taxes, or its country's: another company's is not found (as 176 rules a line's rate).
            'withholdings.*.tax_rate_id' => ['nullable', 'uuid', SaveInvoiceRequest::rateOfCompany()->where('kind', 'withholding')],
            'withholdings.*.base' => ['nullable', 'decimal:0,2', 'gt:0'],
            'withholdings.*.amount' => ['required', 'decimal:0,2', 'gt:0'],
            'reverse_withholding' => ['sometimes', 'boolean'],
        ];
    }

    /**
     * Tax withheld typed as a line of a bill or an expense: withholding payable, below zero ("Withholding, -300.00").
     * It credits that account and leaves the supplier that much less, which is what tax withheld does; so it is taken
     * out of the lines and kept with the tax withheld, no tax named, under the line's description. The withholding
     * return, the certificate, Pay bills and a credit then count it as they count any other, and the tax on the other
     * lines does not change. The form shows it again as the line it was typed as (isTyped()).
     *
     * The lines sent with Add withholding come first. When none were sent, the document's own stand, and the ones typed
     * as lines are taken from the lines as sent now.
     *
     * @param  array<string, mixed>  $data  the validated request
     * @return array<string, mixed>  the same, with the typed lines moved
     */
    public static function fromLines(string $type, array $data, ?Document $document = null): array
    {
        $lines = is_array($data['lines'] ?? null) ? array_values($data['lines']) : [];
        if (! in_array($type, self::TYPED, true) || array_filter($lines, LineAccounts::belowZero(...)) === []) {
            return $data;
        }
        $payable = Account::query()->where('system_key', 'withholding_payable')->first(['id', 'name']);
        if ($payable === null) {
            return $data;
        }
        $typed = [];
        $rest = [];
        foreach ($lines as $line) {
            if (strcasecmp((string) ($line['account_id'] ?? ''), (string) $payable->getKey()) !== 0 || ! LineAccounts::belowZero($line)) {
                $rest[] = $line;

                continue;
            }
            $name = trim(mb_substr(trim((string) ($line['description'] ?? '')), 0, 120));
            $typed[] = [
                // Never the plain name, which is a line added with Add withholding that names no tax.
                'name' => $name === '' || $name === self::PLAIN ? trim(mb_substr((string) $payable->name, 0, 120)) : $name,
                'amount' => (string) BigDecimal::of((string) $line['quantity'])->multipliedBy((string) $line['unit_price'])
                    ->multipliedBy(BigDecimal::one()->minus((string) ($line['discount_rate'] ?? '0')))->negated()->toScale(2, Rounding::halfUp()),
            ];
        }
        if ($typed === []) {
            return $data;
        }
        if ($rest === []) {
            throw ValidationException::withMessages(['lines' => ['Add the line the tax is withheld from: tax withheld is taken off what is bought.']]);
        }
        if (array_key_exists('withholdings', $data)) {
            $added = is_array($data['withholdings']) ? array_values($data['withholdings']) : [];
        } else {
            $own = $document !== null && $document->exists ? $document->withholdings()->get() : collect();
            $amount = self::amount(array_key_exists('withholding', $data) ? $data['withholding'] : ($own->isEmpty() ? $document?->withholding : '0'));
            $added = array_key_exists('withholding', $data) || $own->isEmpty()
                ? (bccomp($amount, '0', 2) > 0 ? [['amount' => $amount]] : [])
                : $own->reject(fn ($l) => self::isTyped($l))->map(fn ($l) => ['tax_rate_id' => $l->tax_rate_id, 'base' => $l->base, 'amount' => (string) $l->amount])->values()->all();
        }
        $all = [...$added, ...$typed];
        if (count($all) > self::MAX_LINES) {
            throw ValidationException::withMessages(['withholding' => ['A document takes up to ' . self::MAX_LINES . ' withholding lines.']]);
        }
        unset($data['withholding']);

        return [...$data, 'lines' => $rest, 'withholdings' => $all];
    }

    /** Whether a saved line of withholding was typed as a line of the document (fromLines): no tax named, and a name of its own. */
    public static function isTyped(DocumentWithholdingLine $line): bool
    {
        return $line->tax_rate_id === null && $line->name !== self::PLAIN;
    }

    /**
     * The withholding a document is saved with: its own row's fields (the whole amount, the certificate) and its lines.
     * What was sent, or what it had when nothing was sent. `lines` null leaves the lines as they are; a list replaces
     * them (write()). Nothing for any other type (the column keeps its default). A credit's is worked out from the
     * document it corrects (`$original`).
     *
     * @param  array<string, mixed>  $data  the validated request
     * @return array{fields: array{withholding?: string, withholding_certificate?: ?string}, lines: ?list<array<string, mixed>>}
     */
    public static function resolve(string $type, array $data, ?Document $document, string $total, string $contactId, ?Document $original = null): array
    {
        if (! in_array($type, self::TYPES, true)) {
            return ['fields' => [], 'lines' => null];
        }
        if (in_array($type, self::CREDITS, true)) {
            return self::ofCredit($type, $data, $document, $total, $original);
        }
        $lines = null;
        if (array_key_exists('withholdings', $data)) {
            $lines = self::lines(is_array($data['withholdings']) ? $data['withholdings'] : []);
            $amount = array_reduce($lines, fn (string $sum, array $l) => bcadd($sum, (string) $l['amount'], 2), '0.00');
        } elseif (array_key_exists('withholding', $data)) {
            $amount = self::amount($data['withholding']);
            // The amount its lines already add up to: they stand. Any other amount is one line with no tax named.
            $kept = $document !== null && $document->exists ? $document->withholdings()->get(['amount']) : collect();
            $sum = $kept->reduce(fn (string $s, $l) => bcadd($s, (string) $l->amount, 2), '0.00');
            if ($kept->isEmpty() || bccomp($sum, $amount, 2) !== 0) {
                $lines = bccomp($amount, '0', 2) > 0 ? [self::line(1, null, null, $amount)] : [];
            }
        } else {
            $amount = (string) ($document?->withholding ?? '0.00');   // not sent: as it was, lines and all
        }
        $certificate = array_key_exists('withholding_certificate', $data)
            ? (trim((string) ($data['withholding_certificate'] ?? '')) ?: null)
            : $document?->withholding_certificate;
        if (bccomp($amount, '0', 2) <= 0) {
            return ['fields' => ['withholding' => '0.00', 'withholding_certificate' => null], 'lines' => $lines];   // no tax withheld, no certificate
        }
        if (bccomp($amount, $total, 2) >= 0) {
            throw ValidationException::withMessages(['withholding' => ['The tax withheld is less than the total: the rest is what ' . match ($type) {
                'expense' => 'the supplier is paid.',
                'bill' => 'is owed to the supplier.',
                'invoice' => 'the customer owes you.',
                default => 'the customer paid you.',
            }]]);
        }
        if (in_array($type, ['expense', 'bill'], true) && (bool) Contact::query()->whereKey($contactId)->value('withholding_exempt')) {
            throw ValidationException::withMessages(['withholding' => ['This supplier holds a withholding exemption certificate: no tax is withheld.']]);
        }

        return ['fields' => ['withholding' => $amount, 'withholding_certificate' => $certificate], 'lines' => $lines];
    }

    /**
     * Writes a document's withholding lines again (a draft's on each save; a posted document's once its version is
     * saved, as its other lines). Null leaves them as they are.
     *
     * @param  list<array<string, mixed>>|null  $lines
     */
    public static function write(Document $document, ?array $lines): void
    {
        if ($lines === null) {
            return;
        }
        $document->withholdings()->delete();
        if ($lines !== []) {
            $document->withholdings()->createMany($lines);
        }
        $document->unsetRelation('withholdings');
    }

    /**
     * What the history says of each line, in a few words: "Withholding 3% on 2000.00: 60.00".
     *
     * @return list<string>
     */
    public static function inWords(Document $document): array
    {
        // Loaded here when it is not yet (never lazily: Model::shouldBeStrict).
        return $document->loadMissing('withholdings')->withholdings
            ->map(fn ($l) => trim($l->name . ($l->base !== null ? " on {$l->base}" : '') . ": {$l->amount}"))->values()->all();
    }

    /**
     * What the posting builder adds for it: the withholding account and the amount, in the document's currency; null
     * when nothing was withheld.
     *
     * @return array{account_id: string, amount: Money}|null
     */
    public static function posting(Document $document): ?array
    {
        if (! in_array($document->type, self::TYPES, true) || bccomp((string) ($document->withholding ?? '0'), '0', 2) <= 0) {
            return null;
        }

        return [
            'account_id' => Account::system(in_array($document->type, self::PAYABLE, true) ? 'withholding_payable' : 'withholding_receivable')->getKey(),
            'amount' => Money::of((string) $document->withholding, $document->currency),
        ];
    }

    /**
     * 180: what is due on a document when nothing is paid yet: its total less the tax withheld on a bill, an invoice or a
     * credit. An expense and a cash sale keep their total while a draft, and nothing is due once they are posted.
     */
    public static function due(string $type, string $total, ?string $withholding): string
    {
        return in_array($type, self::SPOT, true) || ! in_array($type, self::TYPES, true)
            ? bcadd($total, '0', 2)
            : bcsub($total, (string) ($withholding ?? '0'), 2);
    }

    /**
     * 180: what the credits already posted for a document gave back of its withholding, what they credited of its
     * total, and how much of that was credited by ones that gave none of it back (`without`: the tax was paid over
     * and the certificate stands). The credit being saved is left out.
     *
     * @return array{withholding: string, total: string, without: string}
     */
    public static function creditedSoFar(Document $original, ?Document $except = null): array
    {
        $credits = Document::query()
            ->where(['type' => in_array($original->type, ['bill', 'expense'], true) ? 'vendor_credit' : 'credit_note', 'original_document_id' => $original->getKey()])
            ->whereIn('status', ['posted', 'part_paid', 'paid'])
            ->when($except !== null && $except->exists, fn ($q) => $q->whereKeyNot($except->getKey()))
            ->get(['id', 'total', 'withholding']);

        return [
            'withholding' => $credits->reduce(fn (string $s, Document $c) => bcadd($s, (string) $c->withholding, 2), '0.00'),
            'total' => $credits->reduce(fn (string $s, Document $c) => bcadd($s, (string) $c->total, 2), '0.00'),
            'without' => $credits->reduce(fn (string $s, Document $c) => bccomp((string) ($c->withholding ?? '0'), '0', 2) > 0 ? $s : bcadd($s, (string) $c->total, 2), '0.00'),
        ];
    }

    /** 180: whether a new credit gives the withholding back when nothing is said: while its original still has something due. */
    public static function reversedByDefault(Document $original): bool
    {
        return bccomp((string) ($original->withholding ?? '0'), '0', 2) > 0 && bccomp((string) $original->amount_due, '0', 2) > 0;
    }

    /**
     * 180: a credit's withholding. Said (`reverse_withholding`), it is that; not said, a saved credit keeps what it does
     * and a new one follows reversedByDefault(). The lines are always worked out again for the total being saved.
     *
     * @param  array<string, mixed>  $data
     * @return array{fields: array{withholding: string, withholding_certificate: ?string}, lines: list<array<string, mixed>>}
     */
    private static function ofCredit(string $type, array $data, ?Document $document, string $total, ?Document $original): array
    {
        $saved = $document !== null && $document->exists;
        $reverse = $original !== null && (array_key_exists('reverse_withholding', $data)
            ? (bool) $data['reverse_withholding']
            : ($saved ? bccomp((string) ($document->withholding ?? '0'), '0', 2) > 0 : self::reversedByDefault($original)));
        $lines = $reverse ? self::inProportion($original, $total, $saved ? $document : null) : [];
        $amount = array_reduce($lines, fn (string $sum, array $l) => bcadd($sum, (string) $l['amount'], 2), '0.00');

        return ['fields' => ['withholding' => $amount, 'withholding_certificate' => null], 'lines' => $lines];
    }

    /**
     * 180: the original's withholding lines in proportion to what a credit of `$total` credits of its total, each rounded
     * to the cent. Never more than is left to give back after its other credits, and all that is left when this credit
     * takes the last of the total and every credit before it gave its part back (so the cents add up). After a credit
     * that left the tax in place, a later one gives back its own part only. Nothing when the original withheld nothing.
     *
     * @return list<array<string, mixed>>
     */
    public static function inProportion(Document $original, string $total, ?Document $except = null): array
    {
        $kept = bcadd((string) ($original->withholding ?? '0'), '0', 2);
        $whole = bcadd((string) $original->total, '0', 2);
        if (bccomp($kept, '0', 2) <= 0 || bccomp($whole, '0', 2) <= 0 || bccomp($total, '0', 2) <= 0) {
            return [];
        }
        $so = self::creditedSoFar($original, $except);
        $left = bcsub($kept, $so['withholding'], 2);
        if (bccomp($left, '0', 2) <= 0) {
            return [];
        }
        $part = fn (string $of): string => (string) BigDecimal::of($of)->multipliedBy($total)->dividedBy($whole, 2, Rounding::halfUp());

        // The original's lines; one saved before lines were kept (172) is one line with no tax named.
        $source = $original->withholdings()->get();
        $drafts = $source->isEmpty()
            ? [['tax' => null, 'base' => null, 'amount' => $part($kept)]]
            : $source->map(fn ($l) => [
                'tax' => $l->tax_rate_id === null ? null : (object) ['id' => $l->tax_rate_id, 'name' => $l->name, 'rate' => $l->rate],
                'base' => $l->base === null ? null : $part((string) $l->base),
                'amount' => $part((string) $l->amount),
            ])->all();
        $drafts = array_values(array_filter($drafts, fn (array $d) => bccomp($d['amount'], '0', 2) > 0));
        $sum = array_reduce($drafts, fn (string $s, array $d) => bcadd($s, $d['amount'], 2), '0.00');

        // The last credit of the document takes all that is left, when every one before it gave its part back; any
        // other gives its own part, and no more than is left.
        $last = bccomp(bcadd($so['total'], $total, 2), $whole, 2) >= 0 && bccomp($so['without'], '0', 2) === 0;
        $target = $last || bccomp($sum, $left, 2) > 0 ? $left : $sum;
        $diff = bcsub($target, $sum, 2);
        if ($drafts === [] && bccomp($target, '0', 2) > 0) {
            $drafts = [['tax' => null, 'base' => null, 'amount' => $target]];
            $diff = '0.00';
        }
        while (bccomp($diff, '0', 2) !== 0 && $drafts !== []) {
            $i = count($drafts) - 1;
            $changed = bcadd($drafts[$i]['amount'], $diff, 2);
            if (bccomp($changed, '0', 2) > 0) {
                $drafts[$i]['amount'] = $changed;
                $diff = '0.00';
            } else {
                array_pop($drafts);
                $diff = $changed;   // what is still to take off the lines before it
            }
        }
        $sum = array_reduce($drafts, fn (string $s, array $d) => bcadd($s, $d['amount'], 2), '0.00');
        if ($drafts === [] || bccomp($sum, $total, 2) >= 0) {
            return [];   // something is always credited to the customer or the supplier as well
        }

        $out = [];
        foreach ($drafts as $i => $d) {
            // A base no more than its amount says nothing (a cent's rounding): the amount alone is kept.
            $base = $d['base'] !== null && bccomp($d['amount'], $d['base'], 2) < 0 ? $d['base'] : null;
            $out[] = self::line($i + 1, $d['tax'], $base, $d['amount']);
        }

        return $out;
    }

    /**
     * The lines as sent, each with its tax's name and rate as they are today. A tax is one of the company's withholding
     * taxes, or its country's, loaded within the company (row-level security, and the rule that validated it).
     *
     * @param  array<int|string, mixed>  $sent
     * @return list<array<string, mixed>>
     */
    private static function lines(array $sent): array
    {
        $sent = array_values(array_filter($sent, 'is_array'));
        $ids = array_values(array_unique(array_filter(array_map(fn (array $l) => is_string($l['tax_rate_id'] ?? null) ? $l['tax_rate_id'] : null, $sent))));
        $taxes = $ids === [] ? collect() : DB::table('tax_rates')->whereIn('id', $ids)->where('kind', 'withholding')
            ->where(LineTax::ofCompany(app(CurrentCompany::class)->get()))->get(['id', 'name', 'rate'])->keyBy('id');

        $out = [];
        foreach ($sent as $i => $l) {
            $id = is_string($l['tax_rate_id'] ?? null) && $l['tax_rate_id'] !== '' ? $l['tax_rate_id'] : null;
            $tax = $id === null ? null : $taxes->get($id);
            if ($id !== null && $tax === null) {
                throw ValidationException::withMessages(["withholdings.{$i}.tax_rate_id" => ['Choose one of this company\'s withholding taxes.']]);
            }
            $amount = self::amount($l['amount'] ?? null);
            if (bccomp($amount, '0', 2) <= 0) {
                throw ValidationException::withMessages(["withholdings.{$i}.amount" => ['Enter the tax withheld, above zero, or remove the line.']]);
            }
            $base = trim((string) ($l['base'] ?? '')) === '' ? null : bcadd((string) $l['base'], '0', 2);
            if ($base !== null && bccomp($amount, $base, 2) >= 0) {
                throw ValidationException::withMessages(["withholdings.{$i}.amount" => ['The tax withheld is less than the amount it is worked out on.']]);
            }
            $out[] = self::line($i + 1, $tax, $base, $amount, isset($l['name']) ? (string) $l['name'] : null);
        }

        return $out;
    }

    /**
     * @param  ?string  $name  what a line with no tax named is called, when it was typed as a line (fromLines)
     * @return array<string, mixed> one line, as its row is written
     */
    private static function line(int $no, ?object $tax, ?string $base, string $amount, ?string $name = null): array
    {
        return [
            'line_no' => $no,
            'tax_rate_id' => $tax?->id,
            'name' => $tax === null ? ($name ?: self::PLAIN) : (mb_substr(trim((string) $tax->name), 0, 120) ?: self::PLAIN),
            'rate' => $tax === null ? null : (string) $tax->rate,
            'base' => $base,
            'amount' => $amount,
        ];
    }

    private static function amount(mixed $value): string
    {
        $v = trim((string) ($value ?? ''));

        return $v === '' ? '0.00' : bcadd($v, '0', 2);
    }
}
