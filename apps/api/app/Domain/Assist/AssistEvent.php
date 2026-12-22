<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * Something the assistant was used for (165). For now one kind, prepared: a record its author saved from a form the
 * assistant had filled in. An event names a record, never what the person typed. Add-only (enforced by the database).
 * Its time and its detail are left to the database: the moment it is logged, and an empty object.
 *
 * @property string $kind prepared
 * @property string|null $subject_type invoice | bill | expense | quote | sales_order | journal_entry | customer | supplier | product
 * @property string|null $subject_id
 * @property \Illuminate\Support\Carbon|null $created_at
 */
class AssistEvent extends Model
{
    use BelongsToCompany;
    use HasUuids;

    public $timestamps = false;

    protected $fillable = ['user_id', 'kind', 'subject_type', 'subject_id'];

    protected $hidden = ['company_id'];

    protected function casts(): array
    {
        return ['created_at' => 'datetime'];
    }
}
