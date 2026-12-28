<?php

declare(strict_types=1);

namespace App\Domain\Tax;

use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Money;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Document;
use Illuminate\Validation\ValidationException;

/**
 * Withholding tax on a document paid on the spot (172). Withholding is taken when a bill is paid (Pay bills) and when a
 * customer pays an invoice (Receive payment); an expense and a cash sale are paid at once, so it is kept on them:
 *
 *   Expense:   the tax withheld from the supplier, owed to the tax authority (withholding payable); the supplier is
 *              paid the rest from the paying account.
 *   Cash sale: the tax the customer withheld, claimed back from the authority against profit tax (withholding
 *              receivable); the money account takes what came in. The sale's total does not change.
 *
 * The database keeps the same rules (never below zero, less than the total, none from an exempt supplier); here they
 * are said in words first. The amount is the person's, from the certificate: the country pack only suggests it
 * (WithholdingAdvice).
 */
final class DocumentWithholding
{
    public const TYPES = ['expense', 'sales_receipt'];

    /**
     * The withholding a document is saved with: what was sent, or what it had when nothing was sent. Nothing for any
     * other type (the column keeps its default).
     *
     * @param  array<string, mixed>  $data  the validated request
     * @return array{withholding?: string, withholding_certificate?: ?string}
     */
    public static function fields(string $type, array $data, ?Document $document, string $total, string $contactId): array
    {
        if (! in_array($type, self::TYPES, true)) {
            return [];
        }
        $amount = array_key_exists('withholding', $data)
            ? self::amount($data['withholding'])
            : (string) ($document?->withholding ?? '0.00');
        $certificate = array_key_exists('withholding_certificate', $data)
            ? (trim((string) ($data['withholding_certificate'] ?? '')) ?: null)
            : $document?->withholding_certificate;
        if (bccomp($amount, '0', 2) <= 0) {
            return ['withholding' => '0.00', 'withholding_certificate' => null];   // no tax withheld, no certificate
        }
        if (bccomp($amount, $total, 2) >= 0) {
            throw ValidationException::withMessages(['withholding' => [$type === 'expense'
                ? 'The tax withheld is less than the total: the rest is what the supplier is paid.'
                : 'The tax withheld is less than the total: the rest is what the customer paid you.']]);
        }
        if ($type === 'expense' && (bool) Contact::query()->whereKey($contactId)->value('withholding_exempt')) {
            throw ValidationException::withMessages(['withholding' => ['This supplier holds a withholding exemption certificate: no tax is withheld.']]);
        }

        return ['withholding' => $amount, 'withholding_certificate' => $certificate];
    }

    /**
     * What the posting builder adds for it: the withholding account and the amount, in the document's currency; null
     * when nothing was withheld.
     *
     * @return array{account_id: string, amount: Money}|null
     */
    public static function posting(Document $document): ?array
    {
        if (! in_array($document->type, self::TYPES, true) || bccomp((string) ($document->withholding ?? '0'), '0', 2) <= 0) {
            return null;
        }

        return [
            'account_id' => Account::system($document->type === 'expense' ? 'withholding_payable' : 'withholding_receivable')->getKey(),
            'amount' => Money::of((string) $document->withholding, $document->currency),
        ];
    }

    private static function amount(mixed $value): string
    {
        $v = trim((string) ($value ?? ''));

        return $v === '' ? '0.00' : bcadd($v, '0', 2);
    }
}
