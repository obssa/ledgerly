<?php

declare(strict_types=1);

namespace App\Domain\Banking\Models;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * A transfer between two of the company's bank, wallet or cash accounts (148). Never changed once posted: voided, or
 * replaced by its edit (the next version under its number).
 *
 * @property string $status posted | voided | replaced
 * @property int $number shown as TRF- and the number
 */
class Transfer extends Model
{
    use BelongsToCompany;
    use HasUuids;

    public const UPDATED_AT = null;

    protected $guarded = ['company_id'];

    protected $hidden = ['company_id'];

    protected function casts(): array
    {
        return ['number' => 'integer', 'version' => 'integer', 'voided_at' => 'datetime'];   // transfer_date stays the Y-m-d string the database gives
    }

    /** The number people see. */
    public function label(): string
    {
        return 'TRF-' . $this->number;
    }
}
