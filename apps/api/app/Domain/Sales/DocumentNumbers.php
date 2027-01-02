<?php

declare(strict_types=1);

namespace App\Domain\Sales;

use App\Domain\Tenancy\Models\Company;
use App\Support\EthiopianCalendar;
use App\Support\FiscalCalendar;
use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Document numbers (database/schema/013_document_numbering.sql, 108). A document takes its number
 * when it is saved: the next in the sequence, from a counter row locked for that instant inside the saving transaction
 * (a save that fails takes none), or a number the person types ("Custom transaction numbers", allowed per type). A
 * draft deleted later leaves a gap. The sequence skips any number already used, so a typed number never collides with
 * it later.
 *
 * What the number says about its date (date_part, 116): by default the month and year of the document's date, then the
 * counter, INV-12-2026-0001 (in E.C. for an Ethiopian-calendar company: INV-03-2019-0001); or the fiscal year,
 * INV-2027-0001 (named by the year, in the company's calendar, it ends in); or nothing, INV-0001. With a date in it the
 * counter restarts each fiscal year, so a month and year never repeat a number.
 */
final class DocumentNumbers
{
    /** Defaults when a company has not changed a type's numbering. */
    public const DEFAULTS = [
        'invoice' => 'INV-', 'credit_note' => 'CN-', 'sales_receipt' => 'SR-', 'quote' => 'QT-', 'sales_order' => 'SO-',
        'bill' => 'BILL-', 'vendor_credit' => 'VC-', 'purchase_order' => 'PO-', 'expense' => 'EXP-',
        // 132: a purchase requisition is numbered like a document, in its own table.
        'purchase_requisition' => 'PR-',
    ];

    /** How the date shows in a number: month and year of the document (the default), its fiscal year, or not at all. */
    public const DATE_PARTS = ['month_year', 'fiscal_year', 'none'];

    /** @return array{doc_type: string, mode: string, prefix: string, date_part: string, include_year: bool, padding: int, allow_custom: bool} */
    public function settings(string $companyId, string $type): array
    {
        $row = DB::table('document_numbering')->where(['company_id' => $companyId, 'doc_type' => $type])->first();

        $datePart = $row->date_part ?? 'month_year';

        return [
            'doc_type' => $type,
            'mode' => $row->mode ?? 'automatic',
            'prefix' => $row->prefix ?? self::DEFAULTS[$type],
            'date_part' => $datePart,
            'include_year' => $datePart !== 'none', // for older screens: whether the counter restarts each fiscal year
            'padding' => (int) ($row->padding ?? 4),
            'allow_custom' => (bool) ($row->allow_custom ?? true),
        ];
    }

    public function isAutomatic(string $companyId, string $type): bool
    {
        return $this->settings($companyId, $type)['mode'] === 'automatic';
    }

    /** Takes the next number not already used. Call only inside the transaction that saves the document. */
    public function take(Company $company, string $type, DateTimeImmutable $date): string
    {
        $s = $this->settings($company->getKey(), $type);
        $key = $this->counterKey($company, $type, $s, $date);
        $stem = $this->stem($company, $s, $date);

        DB::insert('insert into company_sequences (company_id, key, next_value) values (?, ?, 1) on conflict do nothing', [$company->getKey(), $key]);
        $next = (int) DB::table('company_sequences')->where(['company_id' => $company->getKey(), 'key' => $key])->lockForUpdate()->value('next_value');
        $next = $this->firstUnused($company->getKey(), $type, $s, $stem, $next);
        DB::table('company_sequences')->where(['company_id' => $company->getKey(), 'key' => $key])->update(['next_value' => $next + 1]);

        return $this->format($s, $stem, $next);
    }

    /** The number the next document would get, without taking it (the field on a new document, the settings screen). */
    public function preview(Company $company, string $type, DateTimeImmutable $date): string
    {
        $s = $this->settings($company->getKey(), $type);
        $stem = $this->stem($company, $s, $date);
        $next = (int) (DB::table('company_sequences')->where(['company_id' => $company->getKey(), 'key' => $this->counterKey($company, $type, $s, $date)])
            ->value('next_value') ?? 1);

        return $this->format($s, $stem, $this->firstUnused($company->getKey(), $type, $s, $stem, $next));
    }

    /** What a document of this kind is called in a sentence: "expense", "cash sale", "supplier credit". */
    public static function noun(string $type): string
    {
        return match ($type) {
            'bill', 'expense', 'quote' => $type,
            'vendor_credit' => 'supplier credit', 'credit_note' => 'credit note', 'sales_order' => 'sales order',
            'purchase_order' => 'purchase order', 'sales_receipt' => 'cash sale', 'purchase_requisition' => 'requisition',
            default => 'invoice',
        };
    }

    /** The words for a number someone else's document already has. */
    public static function takenMessage(string $type, string $number): string
    {
        $noun = self::noun($type);

        return "{$number} is already used by another {$noun}: every {$noun} number is different.";
    }

    /** Whether a number is free for a document of this kind, whatever its letter case (108); $except is the document itself. */
    public function isFree(string $companyId, string $type, string $number, ?string $except = null): bool
    {
        $q = $type === 'purchase_requisition' ? DB::table('purchase_requisitions')->where('company_id', $companyId)
            : DB::table('documents')->where(['company_id' => $companyId, 'type' => $type]);

        return ! $q->whereRaw('lower(number) = lower(?)', [$number])->when($except, fn ($q, $id) => $q->where('id', '<>', $id))->exists();
    }

    /** From $next on, the first counter value whose number nobody typed already. */
    private function firstUnused(string $companyId, string $type, array $s, string $stem, int $next): int
    {
        for ($i = 0; $i < 100000 && ! $this->isFree($companyId, $type, $this->format($s, $stem, $next)); $i++) {
            $next++;
        }

        return $next;
    }

    /** @param array{prefix: string, padding: int} $s */
    public function format(array $s, string $stem, int $n): string
    {
        return $s['prefix'] . $stem . str_pad((string) $n, $s['padding'], '0', STR_PAD_LEFT);
    }

    /**
     * The date between prefix and counter: "12-2026-" (month and year of the date, in the company's calendar), "2027-" (the
     * fiscal year) or "".
     *
     * @param array{date_part: string} $s
     */
    public function stem(Company $company, array $s, DateTimeImmutable $date): string
    {
        return match ($s['date_part']) {
            'month_year' => $company->calendar === 'ethiopian'
                ? (function () use ($date) {
                    $ec = EthiopianCalendar::fromGregorian($date);

                    // Twelve months in the books: a Pagume date is numbered with Nehase.
                    return sprintf('%02d-%d-', min($ec['month'], 12), $ec['year']);
                })()
                : $date->format('m-Y-'),
            'fiscal_year' => $this->fiscalYear($company, $date) . '-',
            default => '',
        };
    }

    /** The counter a number is taken from: one per fiscal year when the number carries a date, else one for good. */
    private function counterKey(Company $company, string $type, array $s, DateTimeImmutable $date): string
    {
        return 'doc:' . $type . ($s['date_part'] === 'none' ? '' : ':' . $this->fiscalYear($company, $date));
    }

    /** The fiscal year $date falls in, named by the year (in the company's calendar) in which it ends. */
    public function fiscalYear(Company $company, DateTimeImmutable $date): int
    {
        $end = (new FiscalCalendar($company->calendar, (int) $company->fiscal_year_start_month))->yearContaining($date)['end'];

        return $company->calendar === 'ethiopian' ? EthiopianCalendar::fromGregorian($end)['year'] : (int) $end->format('Y');
    }
}
