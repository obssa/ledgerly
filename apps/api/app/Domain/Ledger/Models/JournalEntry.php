<?php

declare(strict_types=1);

namespace App\Domain\Ledger\Models;

use App\Domain\Ledger\Standing;
use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Read model only: entries are written by the PostingService and never updated. */
class JournalEntry extends Model
{
    use BelongsToCompany;
    use HasUuids;

    public $timestamps = false;

    protected $guarded = ['*'];

    protected function casts(): array
    {
        return ['entry_date' => 'date:Y-m-d', 'posted_at' => 'datetime'];
    }

    /** The entries that stand: an entry an edit replaced, and the entry that cancels it, are left out (142). */
    public function scopeStanding(Builder $query): Builder
    {
        return $query->where($this->qualifyColumn('status'), '<>', Standing::REPLACED);
    }

    public function lines(): HasMany
    {
        return $this->hasMany(JournalLine::class)->orderBy('line_no');
    }
}
