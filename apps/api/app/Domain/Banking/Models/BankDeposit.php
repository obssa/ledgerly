<?php

declare(strict_types=1);

namespace App\Domain\Banking\Models;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A bank deposit (131): payments waiting in undeposited funds and other money, banked together. Never changed once
 * posted: voided, or replaced by its edit (the next version under its number).
 *
 * @property string $status posted | voided | replaced
 */
class BankDeposit extends Model
{
    use BelongsToCompany;
    use HasUuids;

    public const UPDATED_AT = null;

    protected $guarded = ['company_id'];

    protected $hidden = ['company_id'];

    protected function casts(): array
    {
        return ['number' => 'integer', 'version' => 'integer'];   // deposit_date stays the Y-m-d string the database gives
    }

    public function lines(): HasMany
    {
        return $this->hasMany(BankDepositLine::class, 'deposit_id')->orderBy('line_no');
    }
}
