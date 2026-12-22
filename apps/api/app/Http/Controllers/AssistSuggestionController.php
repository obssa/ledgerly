<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Assist\AssistantSetting;
use App\Domain\Assist\AssistEvent;
use App\Domain\Assist\Suggestions;
use App\Domain\Sales\Models\Contact;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Suggestions for a form, learned from the company's own books (Domain/Assist/Suggestions). Asked for once, when the
 * person chooses the customer or supplier; never on page load. Read only: a suggestion is put on the form only when
 * the person presses Use, and saved only when they save the form. Whether they used it or dismissed it is kept for
 * them (assist_events, add-only): one they dismissed three times more than they used it, for that contact, is no
 * longer offered to them. Nothing in the books changes either way, so no audit record is written for an answer.
 */
final class AssistSuggestionController extends Controller
{
    /**
     * Each form that asks: the permission that writes it, whether its party is a customer or a supplier, the kinds of
     * past document learned from (each kept only when the role may see that kind), and whether an account is learned
     * (a sales form takes its accounts from its products, so none is).
     */
    private const FORMS = [
        'invoice' => ['invoices.create', 'customer', ['invoice', 'sales_receipt'], false],
        'sales_receipt' => ['invoices.create', 'customer', ['sales_receipt', 'invoice'], false],
        'quote' => ['invoices.create', 'customer', ['invoice', 'sales_receipt'], false],
        'sales_order' => ['invoices.create', 'customer', ['invoice', 'sales_receipt'], false],
        'bill' => ['bills.create', 'supplier', ['bill', 'expense'], true],
        'purchase_order' => ['bills.create', 'supplier', ['bill', 'expense'], true],
        'expense' => ['expenses.create', 'supplier', ['expense', 'bill'], true],
    ];

    /** The permission that shows each kind of past document on its own pages. */
    private const SEEN_WITH = ['invoice' => 'invoices.view', 'sales_receipt' => 'invoices.view', 'bill' => 'bills.view', 'expense' => 'expenses.view'];

    public function __construct(private readonly CurrentCompany $current, private readonly Suggestions $suggestions)
    {
    }

    public function show(Request $request): JsonResponse
    {
        [$contact, $form] = $this->asked($request);
        [, , $types, $learnAccount] = self::FORMS[$form];
        $membership = $this->current->membership();
        $seen = array_values(array_filter($types, static fn (string $t): bool => $membership->can(self::SEEN_WITH[$t])));

        return response()->json(['data' => $this->suggestions->for($contact, $seen, $learnAccount, $this->hidden($request, $contact))]);
    }

    /** A suggestion used or dismissed, for the person who did it. Nothing in the books changes. */
    public function answer(Request $request): JsonResponse
    {
        [$contact] = $this->asked($request);
        $data = $request->validate([
            'part' => ['required', 'string', Rule::in(Suggestions::PARTS)],
            'answer' => ['required', 'string', Rule::in(['used', 'dismissed'])],
        ]);
        AssistEvent::query()->create([
            'user_id' => (string) $request->user()->getKey(),
            'kind' => $data['answer'] === 'used' ? 'suggestion_used' : 'suggestion_dismissed',
            'subject_type' => 'contact', 'subject_id' => (string) $contact->getKey(),
            'detail' => ['part' => $data['part']],
        ]);

        return response()->json(['data' => ['part' => $data['part'], 'answer' => $data['answer']]], 201);
    }

    /**
     * The checks both routes make, in order: the assistant may be used and is offered, the person may write the form,
     * and the contact is one of the company's of the right kind (the model's company scope, and row-level security).
     *
     * @return array{0: Contact, 1: string}
     */
    private function asked(Request $request): array
    {
        $this->authorizeCompany('assistant.use');
        if (! AssistantSetting::offered($this->current->membership(), $this->current->get())) {
            abort(response()->json(['message' => 'The assistant is switched off.', 'type' => 'AssistantOff'], 403));
        }
        $data = $request->validate([
            'form' => ['required', 'string', Rule::in(array_keys(self::FORMS))],
            'contact_id' => ['required', 'uuid'],
        ]);
        [$permission, $party] = self::FORMS[$data['form']];
        $this->authorizeCompany($permission);
        $contact = Contact::query()->where($party === 'customer' ? 'is_customer' : 'is_vendor', true)->findOrFail($data['contact_id']);

        return [$contact, (string) $data['form']];
    }

    /**
     * The parts this person has dismissed DISMISSED times more than they used them, for this contact. Counted, not
     * ordered, so the answer does not depend on which of two events at the same moment came first.
     *
     * @return list<string>
     */
    private function hidden(Request $request, Contact $contact): array
    {
        $events = AssistEvent::query()
            ->where(['user_id' => (string) $request->user()->getKey(), 'subject_type' => 'contact', 'subject_id' => (string) $contact->getKey()])
            ->whereIn('kind', ['suggestion_used', 'suggestion_dismissed'])
            ->limit(1000)
            ->get(['kind', 'detail']);
        $net = [];
        foreach ($events as $e) {
            $part = is_array($e->detail) ? ($e->detail['part'] ?? null) : null;
            if (is_string($part)) {
                $net[$part] = ($net[$part] ?? 0) + ($e->kind === 'suggestion_dismissed' ? 1 : -1);
            }
        }

        return array_keys(array_filter($net, static fn (int $n): bool => $n >= Suggestions::DISMISSED));
    }
}
