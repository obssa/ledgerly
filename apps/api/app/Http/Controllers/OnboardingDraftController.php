<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What a person has typed in the company set-up form, kept on their own user row (115) until the company is made:
 * confirming the email address from its link, or coming back on another device, opens the form as they left it.
 * Only their own row is read or written (users' row-level security, 008). A draft may be unfinished or not yet
 * valid, so each field is only bounded here; CompanyController::store checks everything when the company is made.
 */
final class OnboardingDraftController extends Controller
{
    /** The set-up form's fields and their longest values (CompanyController::store). */
    public const FIELDS = [
        'legal_name' => 200, 'trading_name' => 200, 'legal_form' => 40,
        'address_line1' => 200, 'address_line2' => 200, 'city' => 100, 'region' => 100, 'postal_code' => 20,
        'country_code' => 2, 'base_currency' => 3, 'industry' => 60, 'chart' => 10, 'tin' => 30, 'vat_registered' => 5, 'track_classes' => 5, 'track_locations' => 5, 'vat_number' => 30,
        'phone' => 30, 'email' => 190, 'website' => 200, 'calendar' => 20, 'timezone' => 64, 'date_format' => 20,
        'fiscal_year_start_month' => 2, 'conversion_date' => 10,
    ];

    public function show(Request $request): JsonResponse
    {
        return response()->json(['draft' => (object) ($request->user()->onboarding_draft ?? [])]);
    }

    public function update(Request $request): JsonResponse
    {
        $rules = [];
        foreach (self::FIELDS as $field => $max) {
            $rules[$field] = ['nullable', 'string', "max:{$max}"];
        }
        // Only the form's own fields are kept; anything else sent is ignored.
        $draft = array_filter($request->validate($rules), fn ($v) => is_string($v) && trim($v) !== '');

        $user = $request->user();
        $user->forceFill(['onboarding_draft' => $draft === [] ? null : $draft])->save();

        return response()->json(['draft' => (object) $draft]);
    }
}
