<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Banking\Models\BankTransaction;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The account a statement line probably goes to, learned from how the company categorised lines like it before:
 * lines of the past 24 months, money in the same direction, whose payee words are the same (one line's words all among
 * the other's, after the words every bank line carries are set aside). Suggested only when most of those lines went to
 * one account, at least two of them. Lines split over several accounts, and categorisations since undone, teach
 * nothing. With it comes the words the lines have in common, for a bank rule the person may make from it.
 *
 * Read only; the words are compared here, in PHP, on text already read, so nothing from a statement becomes SQL. Every
 * query is the company's own under row-level security.
 */
final class BankLearning
{
    public const MONTHS = 24;

    /** The most past lines read. */
    public const READ = 3000;

    /** Words that say how money moved rather than who it was with. */
    private const COMMON = ['the', 'and', 'for', 'from', 'via', 'with', 'payment', 'payments', 'pay', 'paid', 'transfer', 'transfers', 'trf', 'trx', 'txn',
        'ref', 'reference', 'deposit', 'withdrawal', 'credit', 'debit', 'mobile', 'money', 'bank', 'online', 'charge', 'charges', 'fee', 'fees', 'inward',
        'outward', 'incoming', 'outgoing', 'received', 'sent', 'account', 'acct', 'branch', 'cheque', 'chq', 'invoice', 'inv', 'bill', 'jan', 'feb', 'mar',
        'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'january', 'february', 'march', 'april', 'june', 'july', 'august',
        'september', 'october', 'november', 'december'];

    /**
     * @param Collection<int, BankTransaction> $lines lines to review
     * @return array<string, array{account: array{id: string, code: string, name: string}, uses: int, of: int, words: ?string}>
     */
    public function for(Collection $lines): array
    {
        if ($lines->isEmpty()) {
            return [];
        }
        $past = DB::table('bank_transactions as bt')
            ->join('journal_lines as bl', fn ($j) => $j->on('bl.company_id', '=', 'bt.company_id')->on('bl.id', '=', 'bt.journal_line_id'))
            ->join('journal_entries as e', fn ($j) => $j->on('e.company_id', '=', 'bl.company_id')->on('e.id', '=', 'bl.journal_entry_id'))
            ->join('journal_lines as l', fn ($j) => $j->on('l.company_id', '=', 'e.company_id')->on('l.journal_entry_id', '=', 'e.id')->on('l.id', '<>', 'bl.id'))
            ->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->whereIn('bt.status', ['categorised', 'reconciled'])
            ->where(['e.source_type' => 'bank_transaction', 'e.status' => 'posted'])
            ->where('bt.posted_on', '>=', now()->subMonths(self::MONTHS)->format('Y-m-d'))
            ->orderByDesc('bt.posted_on')->orderBy('bt.id')
            ->limit(self::READ)
            ->get(['bt.id', 'bt.description', 'bt.amount', 'l.account_id', 'a.code', 'a.name'])
            ->groupBy('id')
            ->filter(fn (Collection $rows): bool => $rows->count() === 1)   // a split line teaches nothing
            ->map(fn (Collection $rows): object => $rows->first())
            ->map(fn (object $r): array => ['in' => ! str_starts_with(trim((string) $r->amount), '-'), 'words' => self::words((string) $r->description),
                'text' => mb_strtolower((string) $r->description), 'account' => ['id' => (string) $r->account_id, 'code' => (string) $r->code, 'name' => (string) $r->name]])
            ->filter(fn (array $p): bool => $p['words'] !== [])
            ->values();

        $out = [];
        foreach ($lines as $line) {
            $words = self::words((string) $line->description);
            if ($words === []) {
                continue;
            }
            $in = ! str_starts_with(trim((string) $line->amount), '-');
            $alike = $past->filter(fn (array $p): bool => $p['in'] === $in && self::sameWords($words, $p['words']))->values();
            $of = $alike->count();
            $counts = $alike->countBy(fn (array $p): string => $p['account']['id']);
            if ($counts->isEmpty()) {
                continue;
            }
            $top = $counts->sortDesc()->keys()->first();   // of equals, the one most recently used (the lines are newest first)
            $uses = (int) $counts[$top];
            if ($uses < Suggestions::AT_LEAST || $uses * 2 <= $of) {
                continue;
            }
            $voters = $alike->filter(fn (array $p): bool => $p['account']['id'] === $top);
            $out[(string) $line->getKey()] = ['account' => $voters->first()['account'], 'uses' => $uses, 'of' => $of,
                'words' => self::shared((string) $line->description, $voters->pluck('text')->all())];
        }

        return $out;
    }

    /**
     * A line's payee words: letters only, three or more of them, lower case, without the words every bank line carries.
     *
     * @return list<string> sorted, each once
     */
    public static function words(string $description): array
    {
        $words = preg_split('/[^\p{L}]+/u', mb_strtolower($description), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $words = array_values(array_unique(array_filter($words, fn (string $w): bool => mb_strlen($w) >= 3 && ! in_array($w, self::COMMON, true))));
        sort($words);

        return $words;
    }

    /** @param list<string> $a @param list<string> $b whether one line's words are all among the other's */
    public static function sameWords(array $a, array $b): bool
    {
        $both = array_intersect($a, $b);

        return $both !== [] && (count($both) === count($a) || count($both) === count($b));
    }

    /**
     * The longest run of whole words in the line's description that every one of the other lines also contains, as a
     * bank rule matches it (case does not matter). Null when there is none of at least four letters.
     *
     * @param list<string> $others lower-case descriptions
     */
    public static function shared(string $description, array $others): ?string
    {
        $words = preg_split('/\s+/u', trim(mb_strtolower($description)), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $best = null;
        for ($i = 0, $n = count($words); $i < $n; $i++) {
            for ($j = $n; $j > $i; $j--) {
                $run = implode(' ', array_slice($words, $i, $j - $i));
                if ($best !== null && mb_strlen($run) <= mb_strlen($best)) {
                    break;
                }
                if (preg_match_all('/\p{L}/u', $run) >= 4 && self::inAll($run, $others)) {
                    $best = $run;
                    break;
                }
            }
        }

        return $best === null ? null : mb_substr($best, 0, 100);
    }

    /** @param list<string> $others */
    private static function inAll(string $run, array $others): bool
    {
        foreach ($others as $text) {
            if (! str_contains($text, $run)) {
                return false;
            }
        }

        return true;
    }
}
