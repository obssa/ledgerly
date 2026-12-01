<?php

declare(strict_types=1);

namespace App\Http;

use App\Domain\Banking\Models\BankTransaction;
use App\Domain\Banking\Models\Reconciliation;
use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use App\Http\Controllers\BankAccountController;
use Illuminate\Routing\Router;
use Illuminate\Support\Str;

/**
 * How a route's {invoice}, {quote}, {payment}… becomes the record, each finding only its own kind.
 *
 * Registered from AppServiceProvider, never from routes/api.php: production caches its routes (release.sh runs
 * route:cache), and a cached app never reads the routes file, so bindings written there were silently lost on the
 * live site. A controller whose parameter is named differently from its route's then got an empty model (quotes
 * and sales orders failed with "Undefined array key"), and the others lost the check that a bill's id is not an
 * invoice. Resolved inside the request's tenant transaction, through the company-scoped models.
 */
final class RouteBindings
{
    public static function register(Router $router): void
    {
        // Invoices and bills share one table: a bill's id on an invoice route is not found, and the other way round.
        $documentOf = fn (array $types) => fn (string $id) => Str::isUuid($id)
            ? Document::query()->whereIn('type', $types)->findOrFail($id)
            : abort(404);
        $router->bind('invoice', $documentOf(['invoice', 'credit_note']));
        $router->bind('bill', $documentOf(['bill', 'vendor_credit']));
        $router->bind('expense', $documentOf(['expense']));
        $router->bind('salesReceipt', $documentOf(['sales_receipt']));
        $router->bind('expenseClaim', $documentOf(['bill']));   // 083: the controller checks it is a claim, and whose
        $router->bind('supplierCredit', $documentOf(['vendor_credit']));
        $router->bind('quote', $documentOf(['quote']));
        $router->bind('salesOrder', $documentOf(['sales_order']));
        $router->bind('purchaseOrder', $documentOf(['purchase_order']));

        // Payments received and payments made share one table too.
        $paymentOf = fn (array $where) => fn (string $id) => Str::isUuid($id)
            ? Payment::query()->where($where)->findOrFail($id)
            : abort(404);
        $router->bind('payment', $paymentOf(['direction' => 'in', 'kind' => 'payment']));
        $router->bind('paymentMade', $paymentOf(['direction' => 'out', 'kind' => 'payment']));
        $router->bind('refund', $paymentOf(['kind' => 'refund']));

        // A money account: bank, wallet, cash, or undeposited funds; any other account is not found on these routes.
        $router->bind('bankAccount', fn (string $id) => Str::isUuid($id)
            ? Account::query()->where(fn ($q) => $q->whereIn('subtype', BankAccountController::KINDS)->orWhere('system_key', 'undeposited_funds'))->findOrFail($id)
            : abort(404));
        $router->bind('statementLine', fn (string $id) => Str::isUuid($id) ? BankTransaction::query()->findOrFail($id) : abort(404));
        $router->bind('reconciliation', fn (string $id) => Str::isUuid($id) ? Reconciliation::query()->findOrFail($id) : abort(404));
        $router->bind('account', fn (string $id) => Str::isUuid($id) ? Account::query()->findOrFail($id) : abort(404));
    }
}
