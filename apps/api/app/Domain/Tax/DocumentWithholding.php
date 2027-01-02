<?php

declare(strict_types=1);

namespace App\Domain\Tax;

use App\Domain\Ledger\LineTax;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Http\Requests\SaveInvoiceRequest;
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
 * The database keeps the same rules (never below zero, less than the total, none from an exempt supplier, the lines add
 * up, a withholding tax of the company); here they are said in words first. The amount is the person's, from the
 * certificate: the country pack only suggests it (WithholdingAdvice).
 */
final class DocumentWithholding
{
    public const TYPES = ['expense', 'sales_receipt'];

    /** What a line with no tax named is called: an amount typed before lines were kept, or at a rate not listed. */
    public const PLAIN = 'Tax withheld';

    public const MAX_LINES = 10;

    /**
     * What an expense or a cash sale may send: `withholdings`, a line for each tax withheld; or `withholding`, the whole
     * amount with no tax named; and the number of the certificate.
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
        ];
    }

    /**
     * The withholding a document is saved with: its own row's fields (the whole amount, the certificate) and its lines.
     * What was sent, or what it had when nothing was sent. `lines` null leaves the lines as they are; a list replaces
     * them (write()). Nothing for any other type (the column keeps its default).
     *
     * @param  array<string, mixed>  $data  the validated request
     * @return array{fields: array{withholding?: string, withholding_certificate?: ?string}, lines: ?list<array<string, mixed>>}
     */
    public static function resolve(string $type, array $data, ?Document $document, string $total, string $contactId): array
    {
        if (! in_array($type, self::TYPES, true)) {
            return ['fields' => [], 'lines' => null];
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
            throw ValidationException::withMessages(['withholding' => [$type === 'expense'
                ? 'The tax withheld is less than the total: the rest is what the supplier is paid.'
                : 'The tax withheld is less than the total: the rest is what the customer paid you.']]);
        }
        if ($type === 'expense' && (bool) Contact::query()->whereKey($contactId)->value('withholding_exempt')) {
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
            'account_id' => Account::system($document->type === 'expense' ? 'withholding_payable' : 'withholding_receivable')->getKey(),
            'amount' => Money::of((string) $document->withholding, $document->currency),
        ];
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
            $out[] = self::line($i + 1, $tax, $base, $amount);
        }

        return $out;
    }

    /** @return array<string, mixed> one line, as its row is written */
    private static function line(int $no, ?object $tax, ?string $base, string $amount): array
    {
        return [
            'line_no' => $no,
            'tax_rate_id' => $tax?->id,
            'name' => $tax === null ? self::PLAIN : (mb_substr(trim((string) $tax->name), 0, 120) ?: self::PLAIN),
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
