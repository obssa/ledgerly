<?php

declare(strict_types=1);

namespace App\Domain\Assist\Checks;

/** VAT claimed on a bill or an expense from a supplier with no tax number recorded. */
final class VatWithoutTin implements Check
{
    public function key(): string
    {
        return 'vat_without_tin';
    }

    public function run(CheckInput $in): array
    {
        if (! in_array($in->form, ['bill', 'expense'], true) || $in->contact === null || trim((string) $in->contact->tax_id) !== '') {
            return [];
        }
        $vat = $in->lines()->first(fn (array $l): bool => $l['tax'] !== null && $l['tax']->kind === 'vat' && bccomp((string) $l['tax']->rate, '0', 6) > 0);
        if ($vat === null) {
            return [];
        }

        return [[
            'message' => "{$in->contact->name} has no tax number recorded, and a line claims {$vat['tax']->name}. Add their TIN from their invoice, or check the tax.",
            'reason' => "VAT paid is usually claimed back only with a tax invoice that shows the supplier's TIN.",
        ]];
    }
}
