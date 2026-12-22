<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * Something the assistant was used for (165): prepared, a record its author saved from a form the assistant had filled
 * in; suggestion_used and suggestion_dismissed, a suggestion for a customer or supplier (its detail names which part).
 * An event names a record, never what the person typed. Add-only (enforced by the database). Its time is left to the
 * database: the moment it is logged.
 *
 * @property string $kind prepared | suggestion_used | suggestion_dismissed
 * @property string|null $subject_type invoice | bill | expense | quote | sales_order | journal_entry | customer | supplier | product | contact
 * @property array<string, mixed>|null $detail
 * @property string|null $subject_id
 * @property \Illuminate\Support\Carbon|null $created_at
 */
class AssistEvent extends Model
{
    use BelongsToCompany;
    use HasUuids;

    public $timestamps = false;

    protected $fillable = ['user_id', 'kind', 'subject_type', 'subject_id', 'detail'];

    protected $hidden = ['company_id'];

    protected function casts(): array
    {
        return ['created_at' => 'datetime', 'detail' => 'array'];
    }
}
