<?php

declare(strict_types=1);

namespace App\Domain\Ledger;

use App\Domain\Ledger\Exceptions\NeedsConfirmation;
use App\Domain\Ledger\Exceptions\OpeningLocked;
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
 *
 * preview() is the same list for a screen, before anything is typed: each warning says whether this person may go
 * ahead once they confirm it, and what to tell them when they may not.
 */
final class EditGuard
{
    /** What a request may confirm today (`acknowledge.*`). A closed fiscal year is not asked about yet. */
    public const CONFIRMABLE = [Acknowledged::RECONCILED, Acknowledged::MATCHED, Acknowledged::CLOSED_PERIOD];

    /**
     * Dated on or before the conversion date of locked opening balances (168): never confirmable, for anyone. A screen
     * shows it with can_proceed false; deciding on it is refused.
     */
    public const OPENING_LOCKED = 'opening_locked';

    public function __construct(private readonly PostingService $posting)
    {
    }

    /**
     * What the change touches, each fact once.
     *
     * @param  iterable<JournalEntry>  $entries  the entries the action replaces or reverses
     * @param  array{date?: ?string, account_ids?: list<string>, reversed_on?: ?string}|null  $proposed  the date and accounts as they would be saved, or the day a reversal is dated
     * @param  list<string>  $except  kinds that are not this action's to ask about (a journal reversed on an open day leaves closed books alone)
     * @return list<array<string, mixed>>
     */
    public function warnings(iterable $entries, ?array $proposed = null, array $except = []): array
    {
        $warnings = [];
        $locked = null;
        foreach ($entries as $entry) {
            foreach ($this->posting->editWarnings($entry, $proposed) as $warning) {
                if (! in_array($warning['kind'], $except, true)) {
                    $warnings[json_encode($warning, JSON_THROW_ON_ERROR)] = $warning;
                }
            }
            $until = OpeningLock::until((string) $entry->company_id);
            $dates = [substr((string) $entry->entry_date, 0, 10), ...(isset($proposed['date']) ? [(string) $proposed['date']] : [])];
            if ($until !== null && min($dates) <= $until) {
                $locked = ['kind' => self::OPENING_LOCKED, 'locked_until' => $until];
            }
        }

        return [...($locked === null ? [] : [$locked]), ...array_values($warnings)];
    }

    /**
     * The warnings as a screen shows them before the person starts: `can_proceed` is false on closed books for
     * anyone but an owner or admin, with `ask` saying who can (no date in the words: `closed_until` carries it, for
     * the screen to write the company's way).
     *
     * @param  iterable<JournalEntry>  $entries
     * @param  list<string>  $except
     * @return list<array<string, mixed>>
     */
    public function preview(iterable $entries, ?Membership $membership, ?array $proposed = null, array $except = []): array
    {
        return array_map(function (array $warning) use ($membership) {
            if ($warning['kind'] === self::OPENING_LOCKED) {
                return [...$warning, 'can_proceed' => false, 'ask' => OpeningLocked::asAt((string) $warning['locked_until'])->getMessage()];
            }
            $may = $warning['kind'] !== Acknowledged::CLOSED_PERIOD || (bool) $membership?->can('periods.reopen');

            return [...$warning, 'can_proceed' => $may,
                ...($may ? [] : ['ask' => 'Only an owner or admin can change a transaction in a closed period. Ask an owner or admin.'])];
        }, $this->warnings($entries, $proposed, $except));
    }

    /**
     * @param  iterable<JournalEntry>  $entries
     * @param  ?Membership  $membership  the person's membership of the company: its role's permissions decide closed books
     * @param  array<mixed>  $acknowledge  the request's `acknowledge` list: the kinds the person confirmed
     * @param  ?string  $reason  why, kept with the acknowledgement (the edit's or the void's own reason)
     * @param  string  $what  what the action changes, for the closed-books refusal: "edit INV-0042", "void journal JV-7"
     * @param  list<string>  $except  as warnings()
     *
     * @throws PeriodLocked closed books, and the person is not an owner or admin
     * @throws NeedsConfirmation a warning applies that `acknowledge` does not name
     */
    public function confirm(iterable $entries, ?Membership $membership, array $acknowledge, string $userId, ?string $reason = null, ?array $proposed = null, string $what = 'change this transaction', array $except = []): Acknowledged
    {
        return $this->decide($this->warnings($entries, $proposed, $except), $membership, $acknowledge, $userId, $reason, $what);
    }

    /**
     * Steps 2 to 4 for warnings already gathered: an action that learns more of what it touches as it goes (the
     * accounts of a document's new entry are known only once its lines are saved) gathers them in two readings and
     * decides once on all of them.
     *
     * @param  list<array<string, mixed>>  $warnings  as warnings() gives them
     * @param  array<mixed>  $acknowledge
     *
     * @throws PeriodLocked
     * @throws NeedsConfirmation
     */
    public function decide(array $warnings, ?Membership $membership, array $acknowledge, string $userId, ?string $reason = null, string $what = 'change this transaction'): Acknowledged
    {
        $kinds = array_values(array_unique(array_column($warnings, 'kind')));

        foreach ($warnings as $warning) {
            if ($warning['kind'] === self::OPENING_LOCKED) {
                throw OpeningLocked::asAt((string) $warning['locked_until'], "Cannot {$what}");
            }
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

    /**
     * The closed-period warnings of a change made by opening the books for it and closing them again, dated in them
     * (a transfer's or a deposit's void is reversed on its own day, not on the first open day): marked `reopens`, so
     * the pop-up says the books are opened for it rather than that the reversal is dated after them.
     *
     * @param  list<array<string, mixed>>  $warnings
     * @return list<array<string, mixed>>
     */
    public static function reopening(array $warnings): array
    {
        return self::together(array_map(
            fn (array $w) => $w['kind'] === Acknowledged::CLOSED_PERIOD ? [...$w, 'reopens' => true] : $w,
            $warnings,
        ));
    }

    /**
     * Two readings of the warnings as one list, each fact once, in the order they were found.
     *
     * @param  list<array<string, mixed>>  ...$lists
     * @return list<array<string, mixed>>
     */
    public static function together(array ...$lists): array
    {
        $all = [];
        foreach ($lists as $list) {
            foreach ($list as $warning) {
                $all[json_encode($warning, JSON_THROW_ON_ERROR)] = $warning;
            }
        }

        return array_values($all);
    }
}
