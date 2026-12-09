<?php

declare(strict_types=1);

namespace App\Domain\Sales\Models;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A payment received or made (database/schema/016_payments.sql): recorded once, only ever reversed. */
class Payment extends Model
{
    use BelongsToCompany;
    use HasUuids;

    public $timestamps = false;

    protected $guarded = ['*'];

    protected $hidden = ['company_id'];

    protected function casts(): array
    {
        return ['payment_date' => 'date:Y-m-d', 'created_at' => 'datetime'];
    }

    public function allocations(): HasMany
    {
        return $this->hasMany(PaymentAllocation::class);
    }

    public function contact(): BelongsTo
    {
        return $this->belongsTo(Contact::class);
    }

    /**
     * What the payment brought (amount + tax withheld) and has not settled or refunded: a customer's credit or an advance.
     * What it paid of a journal's owed items (141) counts as settled, as the database's payment_unused() counts it.
     */
    public function unallocated(): string
    {
        if ($this->status !== 'posted') {
            return '0.00';
        }
        $allocated = (string) $this->allocations()->sum('amount');
        $refunded = (string) self::query()->where(['refunds_payment_id' => $this->getKey(), 'status' => 'posted'])->sum('amount');
        $onItems = (string) \Illuminate\Support\Facades\DB::table('open_item_applications')
            ->where(['company_id' => $this->company_id, 'payment_id' => $this->getKey()])->whereNull('reversed_at')->sum('amount');

        return \App\Domain\Ledger\Money::of((string) $this->amount, $this->currency)->plus(\App\Domain\Ledger\Money::of((string) $this->withholding, $this->currency))
            ->minus(\App\Domain\Ledger\Money::of($allocated, $this->currency))->minus(\App\Domain\Ledger\Money::of($refunded, $this->currency))
            ->minus(\App\Domain\Ledger\Money::of($onItems, $this->currency))->toDecimalString();
    }
}
