<?php

declare(strict_types=1);

namespace App\Domain\Ledger\Models;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class Account extends Model
{
    use BelongsToCompany;
    use HasUuids;

    protected $fillable = ['company_id', 'code', 'name', 'type', 'subtype', 'system_key', 'parent_id', 'currency', 'is_active', 'pays_bills', 'bank_details', 'float_amount'];

    protected function casts(): array
    {
        return ['is_active' => 'boolean', 'pays_bills' => 'boolean', 'bank_details' => 'array'];
    }

    /** Look up a system account (e.g. 'accounts_receivable') in the current company. */
    public static function system(string $key): self
    {
        return static::query()->where('system_key', $key)->firstOrFail();
    }

    /**
     * The main accounts above listed ones that a form's account list leaves out (archived, of another kind, kept by
     * documents): the list shows them as headings, so no sub-account appears without the account it sits under. Each
     * once, up the four levels the chart allows; the ids looked up come from the database, never from a request.
     *
     * @param  iterable<self>  $listed
     * @return list<array{id: string, code: string, name: string, parent_id: ?string}>
     */
    public static function above(iterable $listed): array
    {
        $have = [];
        foreach ($listed as $a) {
            $have[$a->getKey()] = true;
        }
        $wanted = [];
        foreach ($listed as $a) {
            if ($a->parent_id !== null && ! isset($have[$a->parent_id])) {
                $wanted[$a->parent_id] = true;
            }
        }
        $out = [];
        for ($level = 0; $level < 4 && $wanted !== []; $level++) {
            $rows = static::query()->whereIn('id', array_keys($wanted))->orderBy('code')->get(['id', 'code', 'name', 'parent_id']);
            $wanted = [];
            foreach ($rows as $r) {
                $have[$r->getKey()] = true;
                $out[] = ['id' => $r->getKey(), 'code' => $r->code, 'name' => $r->name, 'parent_id' => $r->parent_id];
            }
            foreach ($rows as $r) {
                if ($r->parent_id !== null && ! isset($have[$r->parent_id])) {
                    $wanted[$r->parent_id] = true;
                }
            }
        }

        return $out;
    }

    /** Assets and expenses grow with debits; liabilities, equity and income grow with credits. */
    public function isDebitNormal(): bool
    {
        return in_array($this->type, ['asset', 'expense'], true);
    }
}
