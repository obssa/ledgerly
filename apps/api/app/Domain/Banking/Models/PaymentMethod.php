<?php

declare(strict_types=1);

namespace App\Domain\Banking\Models;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * One of the company's payment methods (173): a built-in kind ("Bank transfer") or one of its own ("Telebirr business"),
 * working like one of the six kinds. Switched off, never deleted; what it works like never changes.
 *
 * @property string $name
 * @property string $works_like
 * @property bool $active
 * @property bool $built_in
 */
class PaymentMethod extends Model
{
    use BelongsToCompany;
    use HasUuids;

    protected $fillable = ['name', 'works_like', 'active'];

    protected $hidden = ['company_id'];

    protected function casts(): array
    {
        return ['active' => 'boolean', 'built_in' => 'boolean'];
    }
}
