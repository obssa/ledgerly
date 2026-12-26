<?php

declare(strict_types=1);

namespace App\Domain\Tenancy\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Company extends Model
{
    use HasUuids;

    protected $fillable = [
        'organisation_id', 'legal_name', 'trading_name', 'country_code', 'base_currency',
        'fiscal_year_start_month', 'calendar', 'accounting_basis', 'industry', 'tin',
        'vat_registered', 'vat_number', 'vat_registered_on', 'framework', 'conversion_date', 'books_closed_until', 'settings',
        'timezone', 'phone', 'email', 'website',
        'legal_form', 'address_line1', 'address_line2', 'city', 'region', 'postal_code',
    ];

    protected function casts(): array
    {
        return [
            'vat_registered' => 'boolean',
            'vat_registered_on' => 'date',
            'books_closed_until' => 'date',
            'conversion_date' => 'date',
            'opening_locked_at' => 'datetime',   // 168: set once, never changed (not fillable)
            'settings' => 'array',
        ];
    }

    public function organisation(): BelongsTo
    {
        return $this->belongsTo(Organisation::class);
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(Membership::class);
    }
}
