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
 */
final class AssistantSetting
{
    /** @return array{enabled: bool} */
    public static function settingsOf(Company $company): array
    {
        $kept = (array) ($company->settings['assistant'] ?? []);

        return ['enabled' => (bool) ($kept['enabled'] ?? true)];
    }

    /**
     * The settings as they will be kept, from what was sent: only what was sent changes.
     *
     * @param array<string, mixed> $sent
     * @return array{enabled: bool}
     */
    public static function merge(Company $company, array $sent): array
    {
        $now = self::settingsOf($company);
        if (array_key_exists('enabled', $sent)) {
            $now['enabled'] = (bool) $sent['enabled'];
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
}
