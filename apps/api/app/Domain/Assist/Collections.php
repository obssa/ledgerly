<?php

declare(strict_types=1);

namespace App\Domain\Assist;

use App\Domain\Tenancy\Models\Company;
use App\Http\Controllers\ShareController;
use App\Support\DateFormat;
use Brick\Math\BigDecimal;
use Illuminate\Support\Facades\DB;

/**
 * Who to chase first (the assistant, step 10): the customers with overdue invoices, ranked, each with the next step
 * proposed from what already exists (a reminder by email, a statement by email, a WhatsApp message, a call) and the
 * words of that reminder in its stage (ReminderWording). It reads only; nothing is sent from here: the person reads
 * the words and sends them through the existing routes, or from their own phone.
 *
 * The rank: the amount overdue (in the base currency) times the days the oldest invoice is late, half as much again
 * when the customer is LATER_THAN_USUAL days past their paying habit, and half when they were reminded or sent a
 * statement in the last WAIT_DAYS days. Read with constants and bound values under row-level security.
 */
final class Collections
{
    /** Customers listed, at most. */
    public const LISTED = 25;

    /** After a reminder or statement, give the customer this many days before the next step. */
    public const WAIT_DAYS = 7;

    /** As What needs attention counts "later than usual". */
    public const LATER_THAN_USUAL = 15;

    public function __construct(private readonly PayingHabit $habits)
    {
    }

    /**
     * @param  bool  $mayRemind  the role may send reminders and statements (invoices.create): only then the words and
     *                           the WhatsApp link are given
     * @return array{as_of: string, currency: string, customers: int, total: string, data: list<array<string, mixed>>}
     */
    public function for(Company $company, string $today, bool $mayRemind): array
    {
        $cid = (string) $company->getKey();
        $base = (string) $company->base_currency;
        $open = DB::table('documents as d')->join('contacts as c', fn ($j) => $j->on('c.company_id', '=', 'd.company_id')->on('c.id', '=', 'd.contact_id'))
            ->where('d.company_id', $cid)->where('d.type', 'invoice')->whereIn('d.status', ['posted', 'part_paid'])
            ->where('d.amount_due', '>', 0)->whereNotNull('d.due_date')->where('d.due_date', '<', $today)
            ->orderBy('d.due_date')->orderBy('d.number')->limit(5000)
            ->get(['d.id', 'd.number', 'd.contact_id', 'd.due_date', 'd.currency', 'd.amount_due', 'd.fx_rate', 'c.name', 'c.email', 'c.phone']);
        if ($open->isEmpty()) {
            return ['as_of' => $today, 'currency' => $base, 'customers' => 0, 'total' => '0.00', 'data' => []];
        }
        $ids = $open->pluck('contact_id')->map(fn ($id) => (string) $id)->unique()->values()->all();
        $usual = $this->habits->usual($cid, $today);
        $reminded = DB::table('invoice_reminders as r')->join('documents as d', fn ($j) => $j->on('d.company_id', '=', 'r.company_id')->on('d.id', '=', 'r.document_id'))
            ->where('r.company_id', $cid)->whereIn('d.contact_id', $ids)->groupBy('d.contact_id')
            ->select('d.contact_id')->selectRaw('max(r.sent_at) AS at')->get()->mapWithKeys(fn ($r) => [(string) $r->contact_id => substr((string) $r->at, 0, 10)])->all();
        $stated = DB::table('audit_log')->where('company_id', $cid)->where('action', 'statement_emailed')->where('subject_type', 'customer')
            ->whereIn('subject_id', $ids)->groupBy('subject_id')
            ->select('subject_id')->selectRaw('max(created_at) AS at')->get()->mapWithKeys(fn ($r) => [(string) $r->subject_id => substr((string) $r->at, 0, 10)])->all();
        // Credit notes not yet applied: chasing a customer who holds one starts with applying it.
        $credits = DB::table('documents')->where('company_id', $cid)->where('type', 'credit_note')->whereIn('status', ['posted', 'part_paid'])
            ->where('amount_due', '>', 0)->whereIn('contact_id', $ids)->get(['contact_id', 'amount_due', 'fx_rate'])
            ->groupBy('contact_id')->map(fn ($g) => $g->reduce(fn (BigDecimal $s, $c) => $s->plus(BigDecimal::of((string) $c->amount_due)->multipliedBy((string) $c->fx_rate)), BigDecimal::zero()))->all();

        $total = BigDecimal::zero();
        $rows = [];
        foreach ($open->groupBy('contact_id') as $contact => $docs) {
            $contact = (string) $contact;
            $overdue = $docs->reduce(fn (BigDecimal $s, $d) => $s->plus(BigDecimal::of((string) $d->amount_due)->multipliedBy((string) $d->fx_rate)), BigDecimal::zero())->toScale(2, \App\Domain\Ledger\Rounding::halfUp());
            $total = $total->plus($overdue);
            $oldest = $docs->first();
            $late = PayingHabit::between((string) $oldest->due_date, $today);
            $habit = $usual[$contact] ?? null;
            $laterThanUsual = $habit !== null && $late >= max(0, $habit) + self::LATER_THAN_USUAL;
            $lastContact = max($reminded[$contact] ?? '', $stated[$contact] ?? '') ?: null;
            $since = $lastContact === null ? null : PayingHabit::between($lastContact, $today);
            $waiting = $since !== null && $since < self::WAIT_DAYS;
            $score = $overdue->multipliedBy(min($late, 365))->multipliedBy($laterThanUsual ? '1.5' : '1')->multipliedBy($waiting ? '0.5' : '1');
            $credit = isset($credits[$contact]) ? $credits[$contact]->toScale(2, \App\Domain\Ledger\Rounding::halfUp()) : null;
            $email = trim((string) $oldest->email) !== '';
            $phone = ShareController::international($oldest->phone === null ? null : (string) $oldest->phone);
            $stage = ReminderWording::stageFor($late);
            $next = $credit !== null ? 'apply' : ($waiting ? 'wait' : ($email ? ($docs->count() > 1 ? 'statement' : 'remind') : ($phone !== null ? 'whatsapp' : (trim((string) $oldest->phone) !== '' ? 'call' : 'details'))));
            $dated = fn (?string $d) => $d === null ? null : DateFormat::format($d, $company);
            $row = [
                'contact_id' => $contact, 'name' => (string) $oldest->name,
                'overdue' => (string) $overdue, 'invoices' => $docs->count(), 'days_late' => $late,
                'oldest' => ['id' => (string) $oldest->id, 'number' => (string) $oldest->number, 'due_date' => substr((string) $oldest->due_date, 0, 10),
                    'currency' => (string) $oldest->currency, 'amount_due' => (string) $oldest->amount_due],
                'usual_days_late' => $habit, 'later_than_usual' => $laterThanUsual,
                'last_reminder' => $reminded[$contact] ?? null, 'last_statement' => $stated[$contact] ?? null,
                'wait_until' => $waiting ? (new \DateTimeImmutable($lastContact))->modify('+' . self::WAIT_DAYS . ' days')->format('Y-m-d') : null,
                'credit' => $credit === null ? null : (string) $credit,
                'has_email' => $email, 'has_phone' => trim((string) $oldest->phone) !== '',
                'stage' => $stage, 'next' => $next,
                'email' => null, 'whatsapp_url' => null,
                '_score' => $score,
            ];
            if ($mayRemind) {
                $row['email'] = ReminderWording::email($stage, (string) ($company->trading_name ?: $company->legal_name), (string) $oldest->number,
                    (string) $oldest->currency, number_format((float) $oldest->amount_due, 2), $dated(substr((string) $oldest->due_date, 0, 10)), $late);
                if ($phone !== null) {
                    $text = ReminderWording::whatsapp($stage, (string) ($company->trading_name ?: $company->legal_name), (string) $oldest->name, $base,
                        number_format((float) (string) $overdue, 2), $docs->map(fn ($d) => ['number' => (string) $d->number, 'due' => $dated(substr((string) $d->due_date, 0, 10))])->values()->all());
                    $row['whatsapp_url'] = 'https://wa.me/' . $phone . '?text=' . rawurlencode($text);
                }
            }
            $rows[] = $row;
        }
        usort($rows, fn (array $a, array $b) => $b['_score']->compareTo($a['_score']) ?: strcmp($a['name'], $b['name']));

        return [
            'as_of' => $today, 'currency' => $base, 'customers' => count($rows), 'total' => (string) $total->toScale(2),
            'data' => array_map(function (array $r) {
                unset($r['_score']);

                return $r;
            }, array_slice($rows, 0, self::LISTED)),
        ];
    }
}
