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
     * @param array{class_id?: string, location_id?: string, source?: string} $dims
     * @return array{0: string, 1: list<string>}
     */
    public static function sql(array $dims, string $alias = 'l'): array
    {
        $sql = '';
        $bind = [];
        foreach (self::COLUMNS as $column) {
            if (isset($dims[$column])) {
                $sql .= " AND {$alias}.{$column} = ?::uuid";
                $bind[] = $dims[$column];
            }
        }
        if (isset($dims['source'])) {
            [$kind, $value] = JournalSources::linesSql($dims['source'], $alias);
            $sql .= $kind;
            array_push($bind, ...$value);
        }

        return [$sql, $bind];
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
