<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Staff\StaffLog;
use App\Notifications\AuthenticatorResetBySupport;
use App\Support\ClientAddress;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Validation\ValidationException;

/**
 * A lost authenticator, reset by Evenbooks support staff in the staff console (schema 145, SECURITY.md S8d; the
 * owner's decision of 10 Dec 2026). Someone who lost their phone and has no recovery code left writes to support;
 * staff check who they are, then:
 *
 *   POST staff/accounts/find                  the account an email address belongs to, named for the confirm step
 *   POST staff/accounts/reset-authenticator   the reset, with a reason and how the person's identity was checked
 *
 * The database does the reset and checks the staff token itself (staff_reset_authenticator): the authenticator, the
 * recovery codes and every sign-in go; the password, the memberships and the books stay. It writes the staff log row
 * and an audit record in each of the person's companies in the same transaction. The person is then emailed. A
 * refused try is in the staff log too. The email address travels in the request body, never in an address.
 */
final class StaffAccountController extends Controller
{
    private const NO_ACCOUNT = 'No account with that email address.';

    public function find(Request $request): JsonResponse
    {
        $email = mb_strtolower(trim((string) $request->validate(['email' => ['required', 'string', 'email', 'max:190']])['email']));
        $staff = $request->attributes->get('staff');

        return DB::transaction(function () use ($request, $email, $staff) {
            $row = DB::selectOne('SELECT * FROM staff_user_find(?, ?)', [$request->attributes->get('staff_token_hash'), $email]);
            // Kept either way: who was looked up, or a hash of an address that is no account.
            StaffLog::write($staff->staff_id, null, null, 'account_looked_up', $row === null ? ['found' => false, 'email_hash' => hash('sha256', $email)]
                : ['found' => true, 'email' => $row->account_email], ClientAddress::of($request));
            if ($row === null) {
                return response()->json(['message' => self::NO_ACCOUNT, 'errors' => ['email' => [self::NO_ACCOUNT]]], 422);
            }

            return response()->json($this->account($row, $staff));
        });
    }

    public function resetAuthenticator(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email', 'max:190'],
            'reason' => ['required', 'string', 'min:10', 'max:300'],
            'checked' => ['required', 'string', 'min:10', 'max:300'],
        ], [
            'reason.min' => 'Say why the authenticator is reset: at least ten characters, kept in the staff log.',
            'checked.min' => 'Say how you checked who the person is: at least ten characters, kept in the staff log.',
        ]);
        $email = mb_strtolower(trim($data['email']));
        $staff = $request->attributes->get('staff');
        $hash = $request->attributes->get('staff_token_hash');
        $ip = ClientAddress::of($request);

        // Either the reset's own row, or why it was refused: [field, message, a word for the staff log].
        $done = DB::transaction(function () use ($email, $data, $staff, $hash, $ip) {
            $found = DB::selectOne('SELECT * FROM staff_user_find(?, ?)', [$hash, $email]);
            if ($found === null) {
                return ['email', self::NO_ACCOUNT, 'no_account'];
            }
            if (mb_strtolower((string) $found->account_email) === mb_strtolower((string) $staff->email)) {
                return ['email', 'This is your own account: another staff member resets it.', 'own_account'];
            }
            if (! $found->authenticator) {
                return ['email', 'This account has no authenticator app to reset: it signs in with its password.', 'no_authenticator'];
            }
            try {
                return DB::selectOne('SELECT * FROM staff_reset_authenticator(?, ?, ?, ?, ?)', [$hash, $email, trim($data['reason']), trim($data['checked']), $ip]);
            } catch (QueryException $e) {
                // The database refused: the transaction is over and nothing of the reset stays.
                return match ((string) $e->getCode()) {
                    '54000' => ['email', 'You have reset ten authenticators in the last hour: wait before the next one, or ask another staff member.', 'too_many'],
                    'P0002' => ['email', self::NO_ACCOUNT, 'no_account'],
                    '23514' => ['reason', 'The reset was refused: give a reason and how you checked who the person is, ten characters or more each.', 'refused'],
                    default => throw $e,
                };
            }
        });

        if (is_array($done)) {
            [$field, $message, $why] = $done;
            // Kept although nothing was reset: written in a transaction of its own (a hash of the address typed).
            DB::transaction(fn () => StaffLog::write($staff->staff_id, null, null, 'authenticator_reset_refused', ['email_hash' => hash('sha256', $email), 'why' => $why], $ip));
            throw ValidationException::withMessages([$field => [$message]]);
        }

        // The person is told at once, at the address of their account. The reset stands whether or not the mail goes.
        $emailed = false;
        try {
            Notification::route('mail', [$done->account_email => $done->account_name])->notify(new AuthenticatorResetBySupport(now()->format('j F Y')));
            $emailed = true;
        } catch (\Throwable $e) {
            report($e);
        }

        return response()->json([
            'reset' => true,
            'name' => $done->account_name,
            'email' => $done->account_email,
            'sign_ins_ended' => (int) $done->sign_ins_ended,
            'recovery_codes_removed' => (int) $done->recovery_codes_removed,
            'companies_told' => (int) $done->companies_told,
            'emailed' => $emailed,
        ]);
    }

    /** @return array<string, mixed> what the confirm step shows: who it is, never anything that signs in */
    private function account(object $row, object $staff): array
    {
        return [
            'name' => $row->account_name,
            'email' => $row->account_email,
            'authenticator' => (bool) $row->authenticator,
            'recovery_codes' => (int) $row->recovery_codes,
            'companies' => array_map(fn (array $c) => ['name' => (string) $c['name'], 'role' => (string) $c['role']], (array) json_decode((string) $row->companies, true)),
            'own_account' => mb_strtolower((string) $row->account_email) === mb_strtolower((string) $staff->email),
        ];
    }
}
