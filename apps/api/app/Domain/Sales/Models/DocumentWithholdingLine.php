<?php

declare(strict_types=1);

namespace App\Domain\Sales\Models;

use App\Domain\Tenancy\Models\BelongsToCompany;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * 179: one tax withheld on an expense or a cash sale: the withholding tax (or none named), its name and rate as they
 * were when it was saved, what it was worked out on and the amount. A document's lines add up to its `withholding`
 * (the database checks it), and they are frozen with a posted document as its other lines are.
 */
class DocumentWithholdingLine extends Model
{
    use BelongsToCompany;
    use HasUuids;

    protected $table = 'document_withholdings';

    public $timestamps = false;

    protected $fillable = ['document_id', 'line_no', 'tax_rate_id', 'name', 'rate', 'base', 'amount'];

    public function document(): BelongsTo
    {
        return $this->belongsTo(Document::class);
    }
}
