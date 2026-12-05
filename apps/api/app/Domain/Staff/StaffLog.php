<?php

declare(strict_types=1);

namespace App\Domain\Staff;

use Illuminate\Support\Facades\DB;

/** The staff log (066): every step of the staff console, failures included. Append-only in the database. */
final class StaffLog
{
    /** @param array<string, mixed> $detail */
    public static function write(?string $staffId, ?string $sessionId, ?string $companyId, string $action, array $detail, string $ip): void
    {
        DB::table('staff_log')->insert(['staff_id' => $staffId, 'session_id' => $sessionId, 'company_id' => $companyId, 'action' => $action,
            'detail' => json_encode($detail, JSON_THROW_ON_ERROR), 'ip' => mb_substr($ip, 0, 64)]);
    }
}
