<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Banking\Models\PaymentMethod;
use App\Domain\Banking\PaymentMethods;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * The company's payment methods (173). Every member reads them (each form that records money offers them). Whoever may
 * record a payment received, a payment made or an expense adds one from that form (payment_methods.create); owners and
 * admins rename one and switch it off (company.manage). A method is never deleted and works like what it was made to
 * for good, so every payment made with it still reads it and keeps its kind's rules.
 */
final class PaymentMethodController extends Controller
{
    private const FIELDS = ['name', 'works_like', 'active', 'built_in'];

    public function __construct(private readonly AuditLogger $audit, private readonly CurrentCompany $current)
    {
    }

    /** The methods switched on (with include_inactive, every one): the built-in first, then the company's own by name. */
    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany('company.view');
        $all = $request->boolean('include_inactive');
        $membership = $this->current->membership();

        return response()->json([
            'data' => PaymentMethod::query()->when(! $all, fn ($q) => $q->where('active', true))
                ->orderByDesc('built_in')->orderBy('name')->get(['id', ...self::FIELDS]),
            'can' => ['add' => (bool) $membership?->can('payment_methods.create'), 'manage' => (bool) $membership?->can('company.manage')],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany('payment_methods.create');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:40'],
            'works_like' => ['required', Rule::in(PaymentMethods::KINDS)],
        ], ['works_like.required' => 'Say what it works like: cash, a bank transfer, a cheque, a card, mobile money or other.']);
        $name = $this->freeName($data['name'], null);
        $method = PaymentMethod::query()->create(['name' => $name, 'works_like' => $data['works_like'], 'active' => true]);
        $this->audit->record($this->current->id(), 'created', 'payment_method', $method->getKey(), null,
            $method->only(['name', 'works_like']), userId: $request->user()->getKey());

        return response()->json($method->refresh()->only(['id', ...self::FIELDS]), 201);
    }

    /** Renamed (not a built-in) or switched off and on again. What it works like never changes: add another method. */
    public function update(Request $request, PaymentMethod $paymentMethod): JsonResponse
    {
        $this->authorizeCompany('company.manage');
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:40'],
            'works_like' => ['sometimes', Rule::in([$paymentMethod->works_like])],
            'active' => ['sometimes', 'boolean'],
        ], ['works_like.in' => "{$paymentMethod->name} works like " . strtolower(PaymentMethods::kindName($paymentMethod->works_like))
            . ' for good: add another method instead.']);
        if (isset($data['name'])) {
            $data['name'] = trim((string) $data['name']);
            if ($paymentMethod->built_in && $data['name'] !== $paymentMethod->name) {
                throw ValidationException::withMessages(['name' => ["{$paymentMethod->name} is built in and keeps its name: add a method of your own instead."]]);
            }
            $data['name'] = $this->freeName($data['name'], $paymentMethod);
        }
        $before = $paymentMethod->only(['name', 'active']);
        $paymentMethod->fill(array_intersect_key($data, array_flip(['name', 'active'])));
        $changes = AuditLogger::diff($before, $paymentMethod->only(['name', 'active']));
        if ($changes !== []) {
            $paymentMethod->save();
            $this->audit->record($this->current->id(), 'updated', 'payment_method', $paymentMethod->getKey(),
                array_map(fn (array $c) => $c['old'], $changes), array_map(fn (array $c) => $c['new'], $changes), userId: $request->user()->getKey());
        }

        return response()->json($paymentMethod->refresh()->only(['id', ...self::FIELDS]));
    }

    /** The name as typed, trimmed, when no other method of the company has it (whatever its capitals). */
    private function freeName(string $name, ?PaymentMethod $method): string
    {
        $name = trim($name);
        if ($name === '') {
            throw ValidationException::withMessages(['name' => ['Give the method a name.']]);
        }
        $taken = PaymentMethod::query()->whereRaw('lower(name) = lower(?)', [$name])
            ->when($method, fn ($q, PaymentMethod $m) => $q->whereKeyNot($m->getKey()))->value('name');
        if ($taken !== null) {
            throw ValidationException::withMessages(['name' => ["There is already a payment method called {$taken}."]]);
        }

        return $name;
    }
}
