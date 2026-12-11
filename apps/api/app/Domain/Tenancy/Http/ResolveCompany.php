<?php

declare(strict_types=1);

namespace App\Domain\Tenancy\Http;

use App\Domain\Tenancy\Models\Company;
use App\Domain\Identity\AuthenticatorPolicy;
use App\Domain\Identity\DemoAccounts;
use App\Domain\Tenancy\Models\Membership;
use App\Domain\Tenancy\Support\CurrentCompany;
use App\Domain\Tenancy\Support\DatabaseTenantContext;
use App\Support\DateFormat;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Selects the company for this request from the X-Company-Id header, checks the user is an active member,
 * and adds the company to the transaction's tenant context so row-level security applies to every query
 * that follows. Runs inside RunInTenantTransaction.
 *
 * Refuses owners and admins who have not set up an authenticator app (config/security.php).
 *
 * Also applies the two read-only states: a suspended or cancelled subscription and an archived company
 * can be read and exported but not changed.
 */
final class ResolveCompany
{
    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $companyId = (string) $request->header('X-Company-Id');

        if (! $user || ! Str::isUuid($companyId)) {
            return response()->json(['message' => 'Send the X-Company-Id header with a company you belong to.'], 400);
        }

        // Only the user id is in the context so far, so RLS lets us see the user's own memberships.
        $membership = Membership::query()
            ->where('user_id', $user->getKey())
            ->where('company_id', $companyId)
            ->where('status', 'active')
            ->first();

        if (! $membership) {
            return response()->json(['message' => 'You do not have access to this company.', 'type' => 'NotAMember'], 403);
        }

        // Who works here only with a second factor is the company's choice (SECURITY.md S2, AuthenticatorPolicy):
        // owners and admins by default, everyone, or nobody. The company is read with the person's own rights so far
        // (an active member may read it). Not the shared demo accounts: every visitor uses them, so a second factor
        // would protect nothing, and the database keeps them in the demo company only (018_demo_accounts.sql).
        $settings = Company::query()->whereKey($companyId)->value('settings');
        $policy = AuthenticatorPolicy::of(is_string($settings) ? json_decode($settings, true) : (is_array($settings) ? $settings : null));
        if (AuthenticatorPolicy::requires($policy, (string) $membership->role) && ! $user->mfa_enabled && ! DemoAccounts::isDemo($user)) {
            return response()->json([
                'message' => $policy === AuthenticatorPolicy::EVERYONE
                    ? 'Set up an authenticator app to work in this company: it asks everyone to use one.'
                    : 'Set up an authenticator app to work in this company: it is required for owners and admins.',
                'type' => 'MfaEnrolmentRequired',
                // Which rule asks for it, so the screen can say why (owners and admins, or everyone): the company's
                // own choice, which every active member may read in its settings anyway.
                'policy' => $policy,
            ], 403);
        }

        DatabaseTenantContext::set($user->getKey(), $companyId);
        $company = Company::query()->findOrFail($companyId);
        $this->current->set($company, $membership);

        try {
            if (! $request->isMethodSafe()) {
                $subscription = DB::table('organisations')->where('id', $company->organisation_id)->value('status');

                if (in_array($subscription, ['suspended', 'cancelled'], true)) {
                    return response()->json([
                        'message' => "The subscription is {$subscription}. The books are read-only; you can still view and export them.",
                        'type' => 'SubscriptionReadOnly',
                    ], 402);
                }
                if ($company->status === 'archived') {
                    return response()->json(['message' => 'This company is archived and read-only.', 'type' => 'CompanyArchived'], 423);
                }
            }

            return $this->datesForPeople($next($request), $company);
        } finally {
            $this->current->forget();
        }
    }

    /**
     * A refusal is shown to the person as it stands, so the dates in it are written the company's way (Settings, Date
     * format), wherever the message came from: a controller, the ledger, a validation rule or the database.
     */
    private function datesForPeople(Response $response, Company $company): Response
    {
        if (! $response instanceof JsonResponse || ! in_array($response->getStatusCode(), [409, 422], true)) {
            return $response;
        }
        $body = $response->getData(true);
        if (! is_array($body)) {
            return $response;
        }
        $write = fn (mixed $v) => is_string($v) ? DateFormat::inText($v, $company) : $v;
        if (isset($body['message'])) {
            $body['message'] = $write($body['message']);
        }
        if (is_array($body['errors'] ?? null)) {
            array_walk_recursive($body['errors'], function (mixed &$v) use ($write) {
                $v = $write($v);
            });
        }

        return $response->setData($body);
    }
}
