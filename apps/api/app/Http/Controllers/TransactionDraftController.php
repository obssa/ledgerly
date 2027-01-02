<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Audit\AuditLogger;
use App\Domain\Drafts\Models\TransactionDraft;
use App\Domain\Ledger\Currency;
use App\Domain\Ledger\Exceptions\StaleDocument;
use App\Domain\Ledger\LineTax;
use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\Models\Contact;
use App\Domain\Sales\Models\Payment;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Save as draft for the forms whose documents cannot hold a draft (138, part E2): a journal, a bank deposit, a payment
 * received, a payment of bills, a refund and a transfer. A draft keeps the form's values as the post action sends them
 * (the payload); posting it sends that payload through the very endpoint the form posts to (the same validation, the
 * same domain service, the same audit), in this request's one transaction, and removes the draft.
 *
 * Saving, changing and posting a draft each need that kind's own create permission. A draft is seen by its author and
 * by whoever may post its kind; anyone else gets 404. Row-level security keeps companies apart; the roles live here,
 * not in the database. The payload itself is never written to the audit log.
 */
final class TransactionDraftController extends Controller
{
    public const KINDS = ['journal', 'deposit', 'receive_payment', 'pay_bills', 'refund', 'transfer'];

    /** Any one of them lets a member reach the drafts; each draft then needs its own kind's. */
    private const ANY = ['journals.create', 'banking.deposit', 'payments.receive', 'payments.pay', 'banking.transfer'];

    /** The payload as JSON, in bytes: well inside the database's 256 KB (which counts it as jsonb prints it). */
    private const MAX_BYTES = 160_000;

    public function __construct(private readonly CurrentCompany $current, private readonly AuditLogger $audit)
    {
    }

    /** The drafts this member may see, newest first; of one kind with ?kind=. Without their payloads. */
    public function index(Request $request): JsonResponse
    {
        $this->authorizeCompany($this->anyPermission());
        $q = $request->validate(['kind' => ['nullable', Rule::in(self::KINDS)]]);
        $drafts = $this->visible()->when($q['kind'] ?? null, fn ($b, $kind) => $b->where('kind', $kind))
            ->orderByDesc('updated_at')->orderByDesc('id')->limit(200)->get();
        $names = $this->authors($drafts->pluck('created_by')->all());

        return response()->json(['data' => $drafts->map(fn (TransactionDraft $d) => $this->present($d, $names, false))->values()]);
    }

    public function show(string $transactionDraft): JsonResponse
    {
        $this->authorizeCompany($this->anyPermission());
        $draft = $this->find($transactionDraft);

        return response()->json($this->present($draft, $this->authors([$draft->created_by]), true));
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorizeCompany($this->anyPermission());
        $data = $this->validated($request);
        $this->authorizeCompany(self::permission($data['kind'], $data['payload']));
        $draft = new TransactionDraft(['kind' => $data['kind'], 'payload' => $data['payload'], 'created_by' => $request->user()->getKey(),
            ...$this->summaryColumns($data['kind'], $data['payload'])]);
        $draft->save();
        $draft->refresh();   // the database set its version
        $this->audit->record($this->current->id(), 'draft_saved', 'transaction_draft', $draft->getKey(), null, $this->summary($draft), userId: $request->user()->getKey());

        return response()->json($this->present($draft, $this->authors([$draft->created_by]), true), 201);
    }

    /** A draft saved again, naming the version it was read at; someone else's save in between is a 409. */
    public function update(Request $request, string $transactionDraft): JsonResponse
    {
        $this->authorizeCompany($this->anyPermission());
        $draft = $this->find($transactionDraft);
        $data = $this->validated($request, $draft->kind);
        $version = (int) $request->validate(['lock_version' => ['required', 'integer', 'min:1']])['lock_version'];
        $this->authorizeCompany(self::permission($draft->kind, $data['payload']));
        $before = $this->summary($draft);
        $draft = $this->write($draft, $data['payload'], $version);
        $this->audit->record($this->current->id(), 'draft_saved', 'transaction_draft', $draft->getKey(), $before, $this->summary($draft), userId: $request->user()->getKey());

        return response()->json($this->present($draft, $this->authors([$draft->created_by]), true));
    }

    public function destroy(Request $request, string $transactionDraft): JsonResponse
    {
        $this->authorizeCompany($this->anyPermission());
        $draft = $this->find($transactionDraft);
        TransactionDraft::query()->whereKey($draft->getKey())->delete();
        $this->audit->record($this->current->id(), 'draft_discarded', 'transaction_draft', $draft->getKey(), $this->summary($draft), null, userId: $request->user()->getKey());

        return response()->json(['removed' => true]);
    }

    /**
     * Posts the draft through its kind's own create endpoint, then removes it; both in this request's transaction, so a
     * refusal (403, 422, 409) leaves the draft as it was. Sent with payload and lock_version (the reopened form, posted
     * as it stands now), the draft is first saved with them. The answer is that endpoint's: its status (201, or 202 for
     * a journal that waits for approval) and the document it made.
     */
    public function post(Request $request, string $transactionDraft): JsonResponse
    {
        $this->authorizeCompany($this->anyPermission());
        $draft = $this->find($transactionDraft);
        $version = $request->validate(['lock_version' => [$request->has('payload') ? 'required' : 'nullable', 'integer', 'min:1']])['lock_version'] ?? null;
        if ($request->has('payload')) {
            $data = $this->validated($request, $draft->kind);
            $this->authorizeCompany(self::permission($draft->kind, $data['payload']));
            $draft = $this->write($draft, $data['payload'], (int) $version);
        } elseif ($version !== null && (int) $version !== $draft->lock_version) {
            throw StaleDocument::for('This draft');
        }
        $before = $this->summary($draft);

        [$controller, $method] = self::target($draft->kind, $draft->payload);
        $form = Request::create($request->getPathInfo(), 'POST', $draft->payload);
        $form->headers->set('Accept', 'application/json');
        $form->setUserResolver($request->getUserResolver());
        $form->setRouteResolver($request->getRouteResolver());
        /** @var JsonResponse $response */
        $response = app()->call([app($controller), $method], ['request' => $form]);
        $document = $response->getData(true);

        TransactionDraft::query()->whereKey($draft->getKey())->delete();
        $made = is_array($document) ? ($document['id'] ?? ($document['request']['id'] ?? null)) : null;
        $this->audit->record($this->current->id(), 'draft_posted', 'transaction_draft', $draft->getKey(), $before,
            ['kind' => $draft->kind, 'document_id' => $made, 'waits_for_approval' => $response->getStatusCode() === 202], userId: $request->user()->getKey());

        return response()->json(['kind' => $draft->kind, 'document' => $document], $response->getStatusCode());
    }

    /** The permission a kind's own form needs to post; a refund's depends on its side (money out or in). */
    public static function permission(string $kind, array $payload): string
    {
        return match ($kind) {
            'journal' => 'journals.create',
            'deposit' => 'banking.deposit',
            'receive_payment' => 'payments.receive',
            'pay_bills' => 'payments.pay',
            'refund' => ($payload['side'] ?? null) === 'supplier' ? 'payments.receive' : 'payments.pay',
            'transfer' => 'banking.transfer',
        };
    }

    /**
     * The endpoint each kind's form posts to: the draft is posted by it, never by a copy of it.
     *
     * @return array{0: class-string, 1: string}
     */
    private static function target(string $kind, array $payload): array
    {
        return match ($kind) {
            'journal' => [JournalController::class, 'store'],
            'deposit' => [BankDepositController::class, 'store'],
            'receive_payment' => [PaymentReceivedController::class, 'store'],
            'pay_bills' => [PaymentMadeController::class, 'store'],
            'refund' => [RefundController::class, ($payload['side'] ?? null) === 'supplier' ? 'storeSupplier' : 'storeCustomer'],
            'transfer' => [BankingController::class, 'transfer'],
        };
    }

    /** The first of ANY the member has (so the check passes), or the first of all (so the refusal names it). */
    private function anyPermission(): string
    {
        $membership = $this->current->membership();
        foreach (self::ANY as $permission) {
            if ($membership?->can($permission)) {
                return $permission;
            }
        }

        return self::ANY[0];
    }

    /** The drafts this member may see: their own, and those of every kind they may post. */
    private function visible(): Builder
    {
        $membership = $this->current->membership();
        $kinds = array_values(array_filter(['journal', 'deposit', 'receive_payment', 'pay_bills', 'transfer'],
            fn (string $kind) => (bool) $membership?->can(self::permission($kind, []))));
        $sides = array_values(array_filter(['customer', 'supplier'], fn (string $side) => (bool) $membership?->can(self::permission('refund', ['side' => $side]))));

        return TransactionDraft::query()->where(function (Builder $w) use ($kinds, $sides) {
            $w->where('created_by', (string) auth()->id())->orWhereIn('kind', $kinds);
            if ($sides !== []) {
                $w->orWhere(fn (Builder $r) => $r->where('kind', 'refund')->whereIn('payload->side', $sides));
            }
        });
    }

    /** One of the company's drafts that this member may see, through the company-scoped model (CLAUDE.md rule 4); else 404. */
    private function find(string $id): TransactionDraft
    {
        $draft = Str::isUuid($id) ? TransactionDraft::query()->find($id) : null;
        if ($draft === null || ! ((string) $draft->created_by === (string) auth()->id()
            || $this->current->membership()?->can(self::permission($draft->kind, $draft->payload)))) {
            abort(404);
        }

        return $draft;
    }

    /**
     * The kind (fixed once saved) and the payload: an object of the form's fields, of a size the database keeps. What
     * is in it is checked when the draft is posted, by the form's own endpoint.
     *
     * @return array{kind: string, payload: array<string, mixed>}
     */
    private function validated(Request $request, ?string $kind = null): array
    {
        $data = $request->validate([
            'kind' => [$kind === null ? 'required' : 'nullable', Rule::in($kind === null ? self::KINDS : [$kind])],
            'payload' => ['required', 'array'],
            'payload.side' => [($kind ?? $request->input('kind')) === 'refund' ? 'required' : 'nullable', Rule::in(['customer', 'supplier'])],
        ], [
            'kind.in' => 'A draft stays the kind it was saved as.',
            'payload.required' => 'There is nothing to save yet: fill in at least one field.',
            'payload.side.required' => 'Say whether the refund goes to a customer or comes from a supplier.',
        ]);
        $payload = $request->input('payload');
        if (! is_array($payload) || array_is_list($payload)) {
            throw ValidationException::withMessages(['payload' => ['A draft keeps the form\'s fields by name.']]);
        }
        if (strlen((string) json_encode($payload)) > self::MAX_BYTES) {
            throw ValidationException::withMessages(['payload' => ['This draft is too large to keep. Post it, or split it into smaller entries.']]);
        }

        return ['kind' => $kind ?? $data['kind'], 'payload' => $payload];
    }

    /** Saves the payload over the version read; if someone saved in between, nothing is written and the answer is 409. */
    private function write(TransactionDraft $draft, array $payload, int $version): TransactionDraft
    {
        $changed = TransactionDraft::query()->whereKey($draft->getKey())->where('lock_version', $version)
            ->update(['payload' => json_encode((object) $payload, JSON_THROW_ON_ERROR), ...$this->summaryColumns($draft->kind, $payload)]);
        if ($changed !== 1) {
            throw StaleDocument::for('This draft');
        }

        return TransactionDraft::query()->findOrFail($draft->getKey());
    }

    /**
     * What a list shows of a draft, worked out from its payload: its date, amount, currency and a label (the memo, or
     * who it is with, or the accounts). Every id is loaded through a company-scoped model; anything unreadable is left
     * empty.
     *
     * @param array<string, mixed> $p
     * @return array{label: ?string, amount: ?string, currency: ?string, doc_date: ?string}
     */
    private function summaryColumns(string $kind, array $p): array
    {
        $base = $this->current->get()->base_currency;
        $text = fn (string $key): ?string => is_string($p[$key] ?? null) && trim($p[$key]) !== '' ? trim($p[$key]) : null;
        $account = fn (string $key): ?Account => is_string($p[$key] ?? null) && Str::isUuid($p[$key]) ? Account::query()->find($p[$key]) : null;
        $contact = fn (): ?string => is_string($p['contact_id'] ?? null) && Str::isUuid($p['contact_id']) ? Contact::query()->whereKey($p['contact_id'])->value('name') : null;
        $currency = fn (): ?string => is_string($p['currency'] ?? null) && in_array($p['currency'], Currency::all(), true) ? $p['currency'] : null;
        $lines = is_array($p['lines'] ?? null) ? array_values(array_filter($p['lines'], 'is_array')) : [];

        [$label, $amount, $cur] = match ($kind) {
            'journal' => [$text('memo'), self::sum(array_column($lines, 'debit')), $currency() ?? $base],
            'deposit' => (function () use ($p, $text, $account, $lines, $base) {
                $bank = $account('bank_account_id');
                $payments = is_array($p['payments'] ?? null) ? array_values(array_filter($p['payments'], fn ($id) => is_string($id) && Str::isUuid($id))) : [];
                // 170: a payment in another currency counts for what the bank gave for it, as the form sent it.
                $banked = is_array($p['banked'] ?? null) ? $p['banked'] : [];
                $received = $payments === [] ? [] : Payment::query()->whereIn('id', array_slice($payments, 0, 500))->get(['id', 'amount', 'fee'])
                    ->map(fn ($pay) => self::decimal($banked[$pay->id] ?? null) ?? bcsub((string) $pay->amount, (string) ($pay->fee ?? '0'), 2))->all();
                // 171: other money typed before tax counts with its tax, at its line's rate (included already otherwise;
                // 182: none out of scope of tax).
                $inCurrency = $bank?->currency ?? $base;
                $rates = in_array($p['amounts_are'] ?? null, ['inclusive', 'out_of_scope'], true) ? collect() : LineTax::rates($this->current->get(), $lines);
                $taxes = [];
                foreach ($lines as $l) {
                    $rate = is_string($l['tax_rate_id'] ?? null) ? ($rates[$l['tax_rate_id']] ?? null) : null;
                    if ($rate !== null && ($typed = self::decimal($l['amount'] ?? null)) !== null) {
                        $taxes[] = (string) LineTax::split($typed, (string) $rate->rate, false, $inCurrency)[1];
                    }
                }
                $total = self::sum([...array_column($lines, 'amount'), ...$received, ...$taxes]);
                $cashBack = self::decimal($p['cash_back_amount'] ?? null);

                return [$text('memo') ?? ($bank ? "Deposit to {$bank->name}" : null),
                    $total !== null && $cashBack !== null ? bcsub($total, $cashBack, 2) : $total, $inCurrency];
            })(),
            'transfer' => (function () use ($text, $account, $p, $base) {
                $from = $account('from_account_id');
                $to = $account('to_account_id');

                return [$text('memo') ?? ($from && $to ? "{$from->name} to {$to->name}" : null), self::decimal($p['amount'] ?? null), $from?->currency ?? $base];
            })(),
            default => [$contact(), self::decimal($p['amount'] ?? null), $currency()],
        };
        $date = $p[in_array($kind, ['receive_payment', 'pay_bills', 'refund'], true) ? 'payment_date' : 'date'] ?? null;
        $date = is_string($date) && \DateTimeImmutable::createFromFormat('!Y-m-d', $date)?->format('Y-m-d') === $date ? $date : null;

        return ['label' => $label === null ? null : mb_substr($label, 0, 200), 'amount' => $amount, 'currency' => $cur, 'doc_date' => $date];
    }

    /** A typed amount as a decimal string (commas and spaces dropped), or null when it is not one. */
    private static function decimal(mixed $value): ?string
    {
        $value = is_int($value) || is_float($value) ? (string) $value : (is_string($value) ? str_replace([',', ' '], '', $value) : null);

        return $value !== null && preg_match('/^-?\d{1,18}(\.\d{1,2})?$/', $value) === 1 ? bcadd($value, '0', 2) : null;
    }

    /** @param list<mixed> $values the sum of those that are amounts, or null when none is */
    private static function sum(array $values): ?string
    {
        $total = null;
        foreach ($values as $value) {
            if (($d = self::decimal($value)) !== null) {
                $total = bcadd($total ?? '0', $d, 2);
            }
        }

        return $total;
    }

    /** @param list<mixed> $ids @return array<string, string> user id => name */
    private function authors(array $ids): array
    {
        return DB::table('users')->whereIn('id', array_values(array_unique(array_map('strval', $ids))))->pluck('name', 'id')->all();
    }

    /** @param array<string, string> $names @return array<string, mixed> */
    private function present(TransactionDraft $d, array $names, bool $withPayload): array
    {
        $mine = (string) $d->created_by === (string) auth()->id();

        return [
            'id' => $d->id, 'kind' => $d->kind, 'label' => $d->label, 'amount' => $d->amount, 'currency' => $d->currency, 'date' => $d->doc_date,
            'side' => $d->kind === 'refund' ? ($d->payload['side'] ?? null) : null,
            'created_by' => ['id' => $d->created_by, 'name' => $names[(string) $d->created_by] ?? null], 'mine' => $mine,
            'created_at' => $d->created_at?->toIso8601String(), 'updated_at' => $d->updated_at?->toIso8601String(), 'lock_version' => $d->lock_version,
            ...($withPayload ? ['payload' => (object) $d->payload] : []),
            'can' => ['post' => (bool) $this->current->membership()?->can(self::permission($d->kind, $d->payload)), 'discard' => true],
        ];
    }

    /** What the audit log keeps of a draft: never its payload. @return array<string, mixed> */
    private function summary(TransactionDraft $d): array
    {
        return ['kind' => $d->kind, 'label' => $d->label, 'amount' => $d->amount, 'currency' => $d->currency, 'date' => $d->doc_date, 'lock_version' => $d->lock_version];
    }
}
