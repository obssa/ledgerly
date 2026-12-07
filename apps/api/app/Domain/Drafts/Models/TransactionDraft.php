<?php

declare(strict_types=1);

namespace App\Domain\Drafts\Models;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * A journal, bank deposit, payment received, payment of bills, refund or transfer kept unfinished (138): the form's
 * values as saved, posted later through the same path as the form. Nothing in the ledger reads it.
 *
 * @property string $kind journal | deposit | receive_payment | pay_bills | refund | transfer
 * @property array<string, mixed> $payload
 * @property int $lock_version bumped by the database on every save
 */
class TransactionDraft extends Model
{
    use BelongsToCompany;
    use HasUuids;

    protected $guarded = ['company_id', 'lock_version'];

    protected $hidden = ['company_id'];

    protected function casts(): array
    {
        return ['payload' => 'array', 'lock_version' => 'integer'];   // doc_date stays the Y-m-d string the database gives
    }
}
