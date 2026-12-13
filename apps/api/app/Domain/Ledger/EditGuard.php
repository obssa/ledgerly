<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Exceptions\NeedsConfirmation;
use App\Domain\Ledger\Exceptions\PeriodLocked;
use App\Domain\Ledger\Models\JournalEntry;
use App\Domain\Tenancy\Models\Membership;

/**
 * The one place that decides whether an edit, a void or a reversal may go ahead on what the person has confirmed
 * (schema 150), so every action asks the same way:
 *
 *   1. warnings(): what the change touches (PostingService::editWarnings, for each entry it replaces or reverses).
 *   2. Closed books are for an owner or admin (`periods.reopen`): anyone else is refused, confirmed or not, in the
 *      words the actions have always used.
 *   3. Every kind of warning that applies must be in the request's `acknowledge` list. If one is missing nothing is
 *      changed and the answer is NeedsConfirmation (409) with the warnings: the client shows them and sends the same
 *      request again, naming each kind. A warning that appeared since the person looked is asked about the same way,
 *      so a pop-up that is out of date confirms nothing new. (That the record itself has not changed meanwhile is
 *      the caller's lock version, as before.)
 *   4. Otherwise the answer is the Acknowledged that replace() and reverse() take: exactly the kinds that apply, the
 *      reason and the person. With nothing to warn about it names no kinds and is the same as none.
 *
 * It reads and decides; it changes nothing. Reopening and closing the books around the edit stays with the caller.
 */
final class EditGuard
{
    public function __construct(private readonly PostingService $posting)
    {
    }

    /**
     * What the change touches, each fact once.
     *
     * @param  iterable<JournalEntry>  $entries  the entries the action replaces or reverses
     * @param  array{date?: ?string, account_ids?: list<string>}|null  $proposed  the date and accounts as they would be saved
     * @return list<array<string, mixed>>
     */
    public function warnings(iterable $entries, ?array $proposed = null): array
    {
        $warnings = [];
        foreach ($entries as $entry) {
            foreach ($this->posting->editWarnings($entry, $proposed) as $warning) {
                $warnings[json_encode($warning, JSON_THROW_ON_ERROR)] = $warning;
            }
        }

        return array_values($warnings);
    }

    /**
     * @param  iterable<JournalEntry>  $entries
     * @param  ?Membership  $membership  the person's membership of the company: its role's permissions decide closed books
     * @param  array<mixed>  $acknowledge  the request's `acknowledge` list: the kinds the person confirmed
     * @param  ?string  $reason  why, kept with the acknowledgement (the edit's or the void's own reason)
     * @param  string  $what  what the action changes, for the closed-books refusal: "edit INV-0042", "void journal JV-7"
     *
     * @throws PeriodLocked closed books, and the person is not an owner or admin
     * @throws NeedsConfirmation a warning applies that `acknowledge` does not name
     */
    public function confirm(iterable $entries, ?Membership $membership, array $acknowledge, string $userId, ?string $reason = null, ?array $proposed = null, string $what = 'change this transaction'): Acknowledged
    {
        $warnings = $this->warnings($entries, $proposed);
        $kinds = array_values(array_unique(array_column($warnings, 'kind')));

        foreach ($warnings as $warning) {
            if ($warning['kind'] === Acknowledged::CLOSED_PERIOD && ! $membership?->can('periods.reopen')) {
                throw new PeriodLocked("Books are closed until {$warning['closed_until']}. Only an admin can {$what}.");
            }
        }

        $confirmed = array_filter($acknowledge, fn ($kind) => is_string($kind) && in_array($kind, Acknowledged::KINDS, true));
        if (array_diff($kinds, $confirmed) !== []) {
            throw new NeedsConfirmation($warnings);
        }

        $reason = trim((string) $reason);

        return new Acknowledged($kinds, mb_strlen($reason) < 3 ? Acknowledged::DEFAULT_REASON : mb_substr($reason, 0, 500), $userId);
    }
}
