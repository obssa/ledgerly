<?php

declare(strict_types=1);

namespace App\Domain\Banking\Models;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/** One line of a bank deposit: a payment that waited in undeposited funds, or other money and the account it came from. */
class BankDepositLine extends Model
{
    use BelongsToCompany;
    use HasUuids;

    public const UPDATED_AT = null;

    protected $guarded = ['company_id'];

    protected $hidden = ['company_id'];

    protected function casts(): array
    {
        return ['line_no' => 'integer'];
    }
}
