<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Reports\ReportFilter;
use App\Domain\Tenancy\Support\CurrentCompany;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

/**
 * The choices of the reports' Filter bar (step 11): the company's customers and suppliers (Name), tags, the people who
 * entered transactions (Entered by, former members too; a salesperson is one of them), the currencies it keeps, the
 * payment methods (the six kinds as `methods`, as older screens read them; the company's own list, 173, as
 * `payment_methods`), and its items and warehouses (step 12). Accounts,
 * locations, classes, projects and the kinds of entry come from where every form reads them. Names only: what a member
 * who may see reports already sees on them.
 */
final class ReportFilterController extends Controller
{
    /** Customers and suppliers in one answer; a company with more types the name into the Filter. */
    public const MAX_NAMES = 5000;

    public function __construct(private readonly CurrentCompany $current)
    {
    }

    public function choices(): JsonResponse
    {
        $this->authorizeCompany('reports.view');
        $company = $this->current->get();
        $id = (string) $company->getKey();

        $names = DB::table('contacts')->where('company_id', $id)->orderBy('name')->orderBy('id')->limit(self::MAX_NAMES + 1)
            ->get(['id', 'name', 'is_customer', 'is_vendor', 'is_active']);
        $currencies = DB::table('company_currencies')->where(['company_id' => $id, 'is_enabled' => true])->orderBy('currency')->pluck('currency')
            ->map(fn ($c) => (string) $c)->reject(fn (string $c) => $c === (string) $company->base_currency)->values()->all();

        return response()->json([
            'names' => $names->take(self::MAX_NAMES)->map(fn ($c) => ['id' => $c->id, 'name' => $c->name, 'customer' => (bool) $c->is_customer,
                'supplier' => (bool) $c->is_vendor, 'active' => (bool) $c->is_active])->values()->all(),
            'names_truncated' => $names->count() > self::MAX_NAMES,
            'tags' => DB::table('tags')->where('company_id', $id)->orderBy('name')->get(['id', 'name', 'is_active'])
                ->map(fn ($t) => ['id' => $t->id, 'name' => $t->name, 'active' => (bool) $t->is_active])->all(),
            // Everyone who is or was a member: an entry keeps who entered it after they leave.
            'people' => DB::table('memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.company_id', $id)
                ->where('m.status', '<>', 'invited')->orderBy('u.name')->limit(500)->get(['u.id', 'u.name'])->all(),
            'currencies' => [(string) $company->base_currency, ...$currencies],
            'methods' => ReportFilter::PAYMENT_METHODS,
            // 173: the company's methods as Settings lists them, built-in first; switched off too, since their payments stay.
            'payment_methods' => DB::table('payment_methods')->where('company_id', $id)->orderByDesc('built_in')->orderBy('name')->orderBy('id')
                ->get(['id', 'name', 'works_like', 'active'])
                ->map(fn ($m) => ['id' => $m->id, 'name' => $m->name, 'works_like' => $m->works_like, 'active' => (bool) $m->active])->all(),
            // Step 12: the stock reports' and the sales and purchases' Item, and the stock reports' Warehouse (a salesperson is one of `people`).
            'items' => DB::table('items')->where('company_id', $id)->orderBy('name')->orderBy('id')->limit(self::MAX_NAMES)->get(['id', 'name', 'sku', 'is_active'])
                ->map(fn ($i) => ['id' => $i->id, 'name' => $i->name, 'sku' => $i->sku, 'active' => (bool) $i->is_active])->all(),
            'warehouses' => DB::table('warehouses')->where('company_id', $id)->orderBy('name')->get(['id', 'name', 'is_active'])
                ->map(fn ($w) => ['id' => $w->id, 'name' => $w->name, 'active' => (bool) $w->is_active])->all(),
        ]);
    }
}
