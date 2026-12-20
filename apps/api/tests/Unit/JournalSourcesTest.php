<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domain\Ledger\EntryReference;
use App\Domain\Ledger\JournalSources;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

/**
 * The one list of the kinds of entry (JournalSources) against the code that writes the ledger: a kind that is posted
 * but missing from the list could not be filtered for on any report. This reads the posting code, so adding a kind
 * without adding it to the list fails here.
 */
final class JournalSourcesTest extends TestCase
{
    /** Where the kind is a variable handed on by the caller; each caller's own value is read below. */
    private const HANDED_ON = ['Domain/Ledger/ManualJournal.php', 'Domain/Receivables/ExchangeDifference.php', 'Domain/Sales/InvoicePostingBuilder.php'];

    public function test_every_kind_the_posting_code_writes_is_in_the_list(): void
    {
        $written = [];
        $handedOn = [];
        foreach ($this->sources() as $file => $code) {
            // new JournalDraft(company, date, base, currency, rate, memo, KIND, ...): the seventh argument, or sourceType: by name.
            foreach ($this->calls($code, 'new JournalDraft(') as $args) {
                $kind = $this->named($args) ?? trim($args[6] ?? "'manual'");
                $this->isLiteral($kind) ? $written[trim($kind, "'")] = $file : $handedOn[$file] = $kind;
            }
            // ManualJournal::draft(company, date, memo, lines, sourceId, KIND, ...).
            foreach ($this->calls($code, 'ManualJournal::draft(') as $args) {
                $kind = trim($args[5] ?? "'manual'");
                $this->assertTrue($this->isLiteral($kind), "{$file}: a manual journal's kind is written out, so this test can read it.");
                $written[trim($kind, "'")] = $file;
            }
            // ExchangeDifference::post(side, contact, currency, rows, date, rate, memo, KIND, ...).
            foreach ($this->calls($code, '->difference->post(') as $args) {
                $kind = trim($args[7] ?? '');
                $this->assertTrue($this->isLiteral($kind), "{$file}: an exchange difference's kind is written out, so this test can read it.");
                $written[trim($kind, "'")] = $file;
            }
            // A kind handed to a builder by name: sourceType: 'sales_receipt'.
            if (preg_match_all("/sourceType:\s*'([a-z_]+)'/", $code, $m)) {
                foreach ($m[1] as $kind) {
                    $written[$kind] = $file;
                }
            }
        }
        // A document's entry carries the document's type (InvoicePostingBuilder).
        foreach (EntryReference::DOCUMENT_TYPES as $type) {
            $written[$type] = 'EntryReference::DOCUMENT_TYPES';
        }

        $this->assertSame([], array_values(array_diff(array_keys($handedOn), self::HANDED_ON)),
            'A new place posts with a kind held in a variable: read its callers in this test, then add the file to HANDED_ON.');
        $this->assertGreaterThan(30, count($written), 'the scan found the posting code');
        $missing = array_diff_key($written, JournalSources::ALL);
        $this->assertSame([], $missing, 'Kinds of entry the code writes that JournalSources::ALL does not list (kind => where it is written).');
        $unused = array_diff(array_keys(JournalSources::ALL), array_keys($written));
        $this->assertSame([], array_values($unused), 'Kinds JournalSources::ALL lists that nothing writes any more.');
    }

    public function test_each_kind_has_a_name_and_a_group_and_the_filter_tells_payments_apart(): void
    {
        foreach (JournalSources::ALL as $kind => [$label, $group]) {
            $this->assertMatchesRegularExpression('/^[a-z_]+$/', $kind);
            $this->assertNotSame('', $label);
            $this->assertContains($group, JournalSources::GROUPS, $kind);
        }
        $this->assertSame([...array_keys(JournalSources::ALL), 'payment_received', 'payment_made', 'refund'], JournalSources::filters());
        $this->assertSame('supplier credit', JournalSources::label('vendor_credit'));
        $this->assertSame('something new', JournalSources::label('something_new'));

        $this->assertSame(['e.source_type = ?', 'bill'], JournalSources::condition('bill'));
        [$sql, $kind] = JournalSources::condition('payment_made', 'je', ':source');
        $this->assertSame('payment', $kind);
        $this->assertStringContainsString('je.source_type = :source', $sql);
        $this->assertStringContainsString("sp.kind = 'payment' AND sp.direction = 'out'", $sql);
        [$sql, $bind] = JournalSources::linesSql('refund');
        $this->assertSame(['payment'], $bind);
        $this->assertStringContainsString("sp.kind = 'refund'", $sql);
        $this->assertStringNotContainsString('sp.direction', $sql);
    }

    public function test_nothing_but_a_listed_kind_and_a_fixed_alias_reaches_the_sql(): void
    {
        foreach ([['nothing', 'e', '?'], ["bill' OR 1=1 --", 'e', '?'], ['bill', 'e; DROP TABLE accounts', '?'], ['bill', 'e', "'x'"]] as [$filter, $alias, $placeholder]) {
            try {
                JournalSources::condition($filter, $alias, $placeholder);
                $this->fail("{$filter} / {$alias} / {$placeholder} was taken");
            } catch (InvalidArgumentException) {
                $this->addToAssertionCount(1);
            }
        }
        $this->expectException(InvalidArgumentException::class);
        JournalSources::linesSql('bill', 'l JOIN users u ON true');
    }

    /** @return array<string, string> every PHP file under app/, by its path from app/ */
    private function sources(): array
    {
        $root = dirname(__DIR__, 2) . '/app';
        $out = [];
        foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, RecursiveDirectoryIterator::SKIP_DOTS)) as $file) {
            if ($file->getExtension() === 'php') {
                $out[str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1))] = (string) file_get_contents($file->getPathname());
            }
        }

        return $out;
    }

    /**
     * The arguments of every call that starts with $opening, split at the top level (brackets and strings kept whole).
     *
     * @return list<list<string>>
     */
    private function calls(string $code, string $opening): array
    {
        $out = [];
        $at = 0;
        while (($i = strpos($code, $opening, $at)) !== false) {
            $j = $i + strlen($opening);
            $depth = 1;
            $quote = null;
            $args = [];
            $start = $j;
            for ($n = strlen($code); $j < $n && $depth > 0; $j++) {
                $c = $code[$j];
                if ($quote !== null) {
                    if ($c === '\\') {
                        $j++;
                    } elseif ($c === $quote) {
                        $quote = null;
                    }
                } elseif ($c === "'" || $c === '"') {
                    $quote = $c;
                } elseif ($c === '(' || $c === '[' || $c === '{') {
                    $depth++;
                } elseif ($c === ')' || $c === ']' || $c === '}') {
                    if (--$depth === 0) {
                        $args[] = substr($code, $start, $j - $start);
                    }
                } elseif ($c === ',' && $depth === 1) {
                    $args[] = substr($code, $start, $j - $start);
                    $start = $j + 1;
                }
            }
            $out[] = $args;
            $at = $j;
        }

        return $out;
    }

    /** @param list<string> $args */
    private function named(array $args): ?string
    {
        foreach ($args as $arg) {
            if (preg_match('/^\s*sourceType:\s*(.+)$/s', $arg, $m)) {
                return trim($m[1]);
            }
        }

        return null;
    }

    private function isLiteral(string $argument): bool
    {
        return preg_match("/^'[a-z_]+'$/", $argument) === 1;
    }
}
