<?php

declare(strict_types=1);

namespace App\Domain\Reports;

use App\Domain\Ledger\JournalSources;
use App\Domain\Ledger\Models\Dimension;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * The report filter by class and location: one class and one location at most, each one of the company's own
 * of the right kind (loaded through the company-scoped model). The SQL takes the values as bindings; the column names
 * come from this class's fixed list, never from the request (CLAUDE.md, security rule 1).
 */
final class DimensionFilter
{
    /** The filter's columns, by the kind of dimension. */
    public const COLUMNS = ['class' => 'class_id', 'location' => 'location_id'];

    /** @return array{class_id?: string, location_id?: string} */
    public static function from(Request $request): array
    {
        $q = $request->validate(['class_id' => ['nullable', 'uuid'], 'location_id' => ['nullable', 'uuid']]);
        $out = [];
        foreach (self::COLUMNS as $kind => $column) {
            if (! empty($q[$column])) {
                if (! Dimension::query()->where(['id' => $q[$column], 'kind' => $kind])->exists()) {
                    throw ValidationException::withMessages([$column => ["Choose a {$kind} of this company."]]);
                }
                $out[$column] = (string) $q[$column];
            }
        }

        return $out;
    }

    /**
     * " AND l.class_id = ?::uuid ..." for a ledger alias, with its bindings in order. With a `source` (the profit and
     * loss alone passes one, checked against the list of kinds): only the lines of the entries of that kind.
     *
     * Step 12 (ReportFilter::statementDims): a project as well, and several kinds of entry (`sources`), any of them.
     *
     * @param array{class_id?: string, location_id?: string, project_id?: string, source?: string, sources?: list<string>} $dims
     * @return array{0: string, 1: list<string>}
     */
    public static function sql(array $dims, string $alias = 'l'): array
    {
        $sql = '';
        $bind = [];
        foreach (self::LINE_COLUMNS as $column) {
            if (isset($dims[$column])) {
                $sql .= " AND {$alias}.{$column} = ?::uuid";
                $bind[] = $dims[$column];
            }
        }
        $sources = [...(isset($dims['source']) ? [$dims['source']] : []), ...($dims['sources'] ?? [])];
        if ($sources !== []) {
            $any = [];
            foreach (array_values(array_unique($sources)) as $source) {
                [$kind, $value] = JournalSources::linesSql($source, $alias);
                $any[] = substr($kind, strlen(' AND '));   // "EXISTS (...)": fixed text, its kind bound
                array_push($bind, ...$value);
            }
            $sql .= ' AND (' . implode(' OR ', $any) . ')';
        }

        return [$sql, $bind];
    }

    /** The columns a ledger line carries: a class, a location and a project (documents carry no project of their own). */
    public const LINE_COLUMNS = ['class' => 'class_id', 'location' => 'location_id', 'project' => 'project_id'];

    /**
     * The same filter on a query over journal_lines under $alias (the reports written with the query builder): the
     * line's class, location and project, and its entry of any of the kinds.
     *
     * @param array{class_id?: string, location_id?: string, project_id?: string, source?: string, sources?: list<string>} $dims
     */
    public static function apply(\Illuminate\Database\Query\Builder $q, array $dims, string $alias = 'l'): \Illuminate\Database\Query\Builder
    {
        if ($alias !== 'l') {
            throw new \InvalidArgumentException('alias');
        }
        foreach (self::LINE_COLUMNS as $column) {   // fixed column names, bound ids
            if (isset($dims[$column])) {
                $q->where("l.{$column}", $dims[$column]);
            }
        }
        $sources = array_values(array_unique([...(isset($dims['source']) ? [$dims['source']] : []), ...($dims['sources'] ?? [])]));
        if ($sources !== []) {
            $q->where(function (\Illuminate\Database\Query\Builder $w) use ($sources) {
                foreach ($sources as $source) {
                    $w->orWhere(fn (\Illuminate\Database\Query\Builder $x) => JournalSources::narrowLines($x, $source, 'l'));
                }
            });
        }

        return $q;
    }

    /**
     * A document is in the filter when it has the class (or location), or one of its lines has (tracked per line).
     *
     * @param array{class_id?: string, location_id?: string} $dims
     * @return array{0: string, 1: list<string>}
     */
    public static function documentSql(array $dims, string $alias = 'd'): array
    {
        $sql = '';
        $bind = [];
        foreach (self::COLUMNS as $column) {
            if (isset($dims[$column])) {
                $sql .= " AND ({$alias}.{$column} = ?::uuid OR EXISTS (SELECT 1 FROM document_lines fl WHERE fl.company_id = {$alias}.company_id"
                    . " AND fl.document_id = {$alias}.id AND fl.{$column} = ?::uuid))";
                array_push($bind, $dims[$column], $dims[$column]);
            }
        }

        return [$sql, $bind];
    }
}
