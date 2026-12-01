<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Contracts\Console\Kernel;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Foundation\Application;
use Illuminate\Routing\Route;
use ReflectionMethod;
use ReflectionNamedType;
use Tests\TestCase;

/**
 * Production runs with its routes cached (release.sh: route:cache), and a cached app never reads routes/api.php.
 * On 1 Dec 2026 that silently dropped the route bindings written in that file: every quote and sales order failed
 * to open on the live site, while every test passed. This builds the app the way production does and checks that
 * each record a controller asks for is still found.
 */
class CachedRoutesTest extends TestCase
{
    /** Route parameters that must find only their own kind of record. */
    private const BOUND = [
        'invoice', 'bill', 'expense', 'salesReceipt', 'expenseClaim', 'supplierCredit', 'quote', 'salesOrder', 'purchaseOrder',
        'payment', 'paymentMade', 'refund', 'bankAccount', 'statementLine', 'reconciliation', 'account',
    ];

    public function test_records_are_still_found_when_the_routes_are_cached(): void
    {
        $file = sys_get_temp_dir() . '/ledgerly-routes-' . bin2hex(random_bytes(6)) . '.php';
        $this->useRoutesCache($file);
        try {
            $this->artisan('route:cache')->assertSuccessful();
            $this->assertFileExists($file);

            /** @var Application $app */
            $app = require base_path('bootstrap/app.php');
            $app->make(Kernel::class)->bootstrap();
            $this->assertTrue($app->routesAreCached(), 'the app should be running from the cached routes, as production does');
            $router = $app['router'];

            foreach (self::BOUND as $name) {
                $this->assertNotNull($router->getBindingCallback($name), "{{$name}} lost its binding when the routes were cached");
            }

            // Every model a controller takes comes from its route: by a binding, or by having the parameter's name.
            // Otherwise Laravel hands the controller an empty model, which is what broke quotes.
            $unbound = [];
            foreach ($router->getRoutes()->getRoutes() as $route) {
                /** @var Route $route */
                $controller = $route->getControllerClass();
                $method = $route->getActionMethod();
                if ($controller === null || $method === '' || ! method_exists($controller, $method)) {
                    continue;
                }
                $params = $route->parameterNames();
                $bound = array_filter($params, fn (string $p) => $router->getBindingCallback($p) !== null) !== [];
                foreach ((new ReflectionMethod($controller, $method))->getParameters() as $p) {
                    $type = $p->getType();
                    if ($type instanceof ReflectionNamedType && ! $type->isBuiltin() && is_subclass_of($type->getName(), Model::class)
                        && ! in_array($p->getName(), $params, true) && ! $bound) {
                        $unbound[] = $route->uri() . ' → ' . $controller . '::' . $method . '($' . $p->getName() . ')';
                    }
                }
            }
            $this->assertSame([], $unbound, 'these controllers would get an empty record');
        } finally {
            $this->useRoutesCache(null);
            @unlink($file);
        }
    }

    private function useRoutesCache(?string $file): void
    {
        if ($file === null) {
            unset($_ENV['APP_ROUTES_CACHE'], $_SERVER['APP_ROUTES_CACHE']);
            putenv('APP_ROUTES_CACHE');

            return;
        }
        $_ENV['APP_ROUTES_CACHE'] = $_SERVER['APP_ROUTES_CACHE'] = $file;
        putenv('APP_ROUTES_CACHE=' . $file);
    }
}
