<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Tenancy\Models\Company;
use App\Domain\Tenancy\Models\Membership;

/**
 * The assistant's settings for a company (companies.settings.assistant), changed by an owner or admin in Settings and
 * audited with every other company setting. On unless switched off: nothing of the assistant leaves the platform, so
 * no company has to agree to anything first.
 *
 * Whether a person is offered it: the deployment has it on (config/assistant.php), the company has it on, and their
 * role may use it (assistant.use, which every role has).
 *
 * Getting started, the ordered list of first steps on the Overview: shown to a company in its first NEW_DAYS days,
 * until an owner or admin hides it (or brings it back later). Its progress is read from the books by the pages that
 * already load them; the three steps a company may rightly have nothing to do for (the money accounts its chart came
 * with are enough, no balances to bring in, nobody else to invite) can be marked as not needed, which is what
 * 'skipped' keeps.
 *
 * Checks before saving: all on, unless an owner or admin switches one off ('checks_off', names from Checks::LABELS).
 *
 * Questions it could not answer (166): kept 90 days for Evenbooks to add the answers to the guide, unless an owner or
 * admin switches this off ('questions'); the company's kept questions are then removed at once.
 */
final class AssistantSetting
{
    /**
     * What only owners and admins hold (it is not among the permissions a role can be given) and a guided tour may
     * still be about: the team, and the company's own settings.
     */
    public const ADMIN_ONLY = ['users.manage', 'company.manage'];

    /** The steps of Getting started that a company can mark as not needed: bank accounts, opening balances, a team. */
    public const SKIPPABLE = ['banks', 'opening', 'team'];

    /** How long a company counts as new, in days: Getting started is shown that long unless hidden sooner. */
    public const NEW_DAYS = 90;

    /**
     * The settings as they stand, for the settings page and the Overview.
     *
     * @return array{enabled: bool, getting_started: bool, skipped: list<string>, checks_off: list<string>, questions: bool}
     */
    public static function settingsOf(Company $company): array
    {
        $kept = (array) ($company->settings['assistant'] ?? []);
        $young = $company->created_at !== null && $company->created_at->greaterThan(now()->subDays(self::NEW_DAYS));

        return [
            'enabled' => (bool) ($kept['enabled'] ?? true),
            'getting_started' => array_key_exists('getting_started', $kept) ? (bool) $kept['getting_started'] : $young,
            'skipped' => array_values(array_intersect(self::SKIPPABLE, (array) ($kept['skipped'] ?? []))),
            'checks_off' => array_values(array_intersect(array_keys(Checks\Checks::LABELS), (array) ($kept['checks_off'] ?? []))),
            'questions' => (bool) ($kept['questions'] ?? true),
        ];
    }

    /**
     * The settings as they will be kept, from what was sent: only what was sent changes, and what was never chosen
     * is not written down (so Getting started still ends by itself when the company is no longer new).
     *
     * @param array<string, mixed> $sent
     * @return array<string, mixed>
     */
    public static function merge(Company $company, array $sent): array
    {
        $now = array_intersect_key((array) ($company->settings['assistant'] ?? []), ['enabled' => 1, 'getting_started' => 1, 'skipped' => 1, 'checks_off' => 1, 'questions' => 1]);
        $now['enabled'] = (bool) ($now['enabled'] ?? true);
        foreach (['enabled', 'getting_started', 'questions'] as $switch) {
            if (array_key_exists($switch, $sent)) {
                $now[$switch] = (bool) $sent[$switch];
            }
        }
        if (array_key_exists('skipped', $sent)) {
            $now['skipped'] = array_values(array_intersect(self::SKIPPABLE, (array) $sent['skipped']));
        }
        if (array_key_exists('checks_off', $sent)) {
            $now['checks_off'] = array_values(array_intersect(array_keys(Checks\Checks::LABELS), (array) $sent['checks_off']));
        }

        return $now;
    }

    public static function on(Company $company): bool
    {
        return (bool) config('assistant.enabled') && self::settingsOf($company)['enabled'];
    }

    public static function offered(?Membership $membership, Company $company): bool
    {
        return $membership !== null && self::on($company) && $membership->can('assistant.use');
    }

    /** Whether a question the assistant could not answer is kept for the guide (166): it is offered and the company keeps them. */
    public static function keepsQuestions(?Membership $membership, Company $company): bool
    {
        return self::offered($membership, $company) && self::settingsOf($company)['questions'];
    }

    /** Whether the panel may offer the AI built into the person's browser: the assistant is offered and the deployment allows it. */
    public static function onDevice(?Membership $membership, Company $company): bool
    {
        return (bool) config('assistant.on_device') && self::offered($membership, $company);
    }

    /**
     * What the person's own role lets them do, as permission names (those a role can be given, and the two only owners
     * and admins hold that a tour is about), so the assistant offers a guided tour only for a task they can carry out. It opens nothing: every page and route still checks for itself. Empty when the person
     * is not offered the assistant.
     *
     * @return list<string>
     */
    public static function may(?Membership $membership, Company $company): array
    {
        if ($membership === null || ! self::offered($membership, $company)) {
            return [];
        }

        return array_values(array_filter(
            [...array_keys((array) config('permissions.grantable')), ...self::ADMIN_ONLY],
            static fn (string $permission): bool => $membership->can($permission),
        ));
    }
}
