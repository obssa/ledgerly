<?php

declare(strict_types=1);

namespace App\Domain\Banking;

use App\Domain\Banking\Models\PaymentMethod;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * The company's payment methods (173), as every route that records how money was paid takes them. A method is sent as
 * its kind (one of the six, as before: "cash"), as one of the company's methods by id, or both. The row keeps both: the
 * kind, which every rule tied to a cheque or to cash reads as it always did, and the method, which says which of the
 * company's it was. A kind sent alone takes the company's built-in method of that kind, so every caller that sends only
 * a kind (the demo set-up, the tests, older screens) keeps working and its rows read the same.
 */
final class PaymentMethods
{
    /** The six kinds a method works like, as the database checks them. */
    public const KINDS = ['cash', 'bank_transfer', 'cheque', 'card', 'mobile_money', 'other'];

    /** Each kind's built-in method, by its fixed name: also how a row written before 173, with no method, reads. */
    public const NAMES = ['bank_transfer' => 'Bank transfer', 'cash' => 'Cash', 'cheque' => 'Cheque', 'card' => 'Card',
        'mobile_money' => 'Mobile money', 'other' => 'Other'];

    /**
     * The rules for a method, in place of a list of kinds: the kind ($field: 'method', or an expense's and a cash sale's
     * 'payment_method'), the method's id, or both.
     *
     * @param list<string> $kinds the kinds the route takes
     * @return array<string, list<mixed>>
     */
    public static function rules(string $field = 'method', array $kinds = self::KINDS): array
    {
        return [
            $field => ['required_without:payment_method_id', 'nullable', Rule::in($kinds)],
            'payment_method_id' => ['nullable', 'uuid'],
        ];
    }

    /**
     * The method a request names, made whole. An id is loaded through the company (CLAUDE.md rule 4), is switched on
     * (unless it is the one the row already has, $keep, when the row is edited) and sets the kind; a kind sent with it
     * must agree. A kind sent alone takes the method the row already has when that works like it, else the company's
     * built-in of that kind.
     *
     * @param array<string, mixed> $data the validated request
     * @param list<string> $kinds the kinds the route takes
     * @param ?string $refusedKind why a method of a kind the route does not take is refused
     * @return array<string, mixed> $data with its kind ($field) and payment_method_id
     */
    public static function resolve(array $data, string $field = 'method', ?string $keep = null, array $kinds = self::KINDS, ?string $refusedKind = null): array
    {
        $id = $data['payment_method_id'] ?? null;
        $kind = $data[$field] ?? null;
        if ($id === null || $id === '') {
            if ($kind === null || $kind === '') {
                return $data;
            }
            $kept = $keep === null ? null : PaymentMethod::query()->find($keep);

            return [...$data, 'payment_method_id' => $kept !== null && $kept->works_like === $kind ? (string) $kept->getKey() : self::builtIn((string) $kind)];
        }

        $method = PaymentMethod::query()->find($id)
            ?? throw ValidationException::withMessages(['payment_method_id' => ['Choose one of this company\'s payment methods.']]);
        if (! $method->active && (string) $method->getKey() !== $keep) {
            throw ValidationException::withMessages(['payment_method_id' => ["{$method->name} is switched off: choose another method, or switch it on again in Settings."]]);
        }
        if ($kind !== null && $kind !== '' && $kind !== $method->works_like) {
            throw ValidationException::withMessages([$field => ["{$method->name} works like " . self::kindWords($method->works_like) . ', not ' . self::kindWords((string) $kind) . '.']]);
        }
        if (! in_array($method->works_like, $kinds, true)) {
            throw ValidationException::withMessages(['payment_method_id' => [$refusedKind ?? "{$method->name} works like " . self::kindWords($method->works_like) . ': choose another method here.']]);
        }

        return [...$data, $field => $method->works_like, 'payment_method_id' => (string) $method->getKey()];
    }

    /**
     * The method to write for a kind, when a caller inside the application names only the kind (a scheduled payment
     * confirmed, an order's deposit, an invoice's deposit): the one it gave, else the company's built-in of that kind.
     */
    public static function idFor(?string $id, ?string $kind): ?string
    {
        return $id !== null && $id !== '' ? $id : ($kind === null ? null : self::builtIn($kind));
    }

    /** The company's built-in method of a kind; null for a company that has none (one made before 173 by hand). */
    public static function builtIn(string $kind): ?string
    {
        $id = PaymentMethod::query()->where(['built_in' => true, 'works_like' => $kind])->value('id');

        return $id === null ? null : (string) $id;
    }

    /** How a row's method reads: the company's method by its name, else its kind's built-in name. */
    public static function name(?string $id, ?string $kind): string
    {
        $named = $id === null ? null : PaymentMethod::query()->whereKey($id)->value('name');

        return $named !== null ? (string) $named : self::kindName($kind);
    }

    /**
     * The names of the company's methods, by id, for a list or a report (its own company's under row-level security).
     *
     * @param list<string> $ids
     * @return array<string, string>
     */
    public static function names(array $ids): array
    {
        $ids = array_values(array_unique(array_filter($ids, fn ($id) => is_string($id) && $id !== '')));

        return $ids === [] ? [] : PaymentMethod::query()->whereIn('id', $ids)->pluck('name', 'id')->map(fn ($n) => (string) $n)->all();
    }

    /** A kind as its built-in method is named ("Bank transfer"); anything else as it was kept. */
    public static function kindName(?string $kind): string
    {
        return self::NAMES[$kind ?? ''] ?? (string) $kind;
    }

    /** A kind in a sentence: "mobile money", "a cheque". */
    private static function kindWords(string $kind): string
    {
        return match ($kind) {
            'cheque' => 'a cheque',
            'card' => 'a card',
            'bank_transfer' => 'a bank transfer',
            default => strtolower(self::kindName($kind)),
        };
    }
}
