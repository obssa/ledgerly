<?php

declare(strict_types=1);

namespace App\Support;

use App\Domain\Ledger\Exceptions\LedgerException;
use App\Domain\Ledger\Exceptions\NeedsConfirmation;
use App\Domain\Ledger\Exceptions\StaleDocument;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;
use WeakMap;

/**
 * A short reference for an unexpected server error, the same in the log line and in the answer the person sees, so a
 * report of "it says 3FA9C21B" leads straight to the cause. Only for errors nobody meant to show: a refusal (401, 403,
 * 404, 409, 422, 429) already says what to do, and keeps its own answer.
 */
final class ErrorReference
{
    /** @var WeakMap<Throwable, string>|null */
    private static ?WeakMap $references = null;

    public static function wanted(Throwable $e): bool
    {
        if ($e instanceof HttpExceptionInterface) {
            return $e->getStatusCode() >= 500;
        }

        return ! ($e instanceof ValidationException || $e instanceof AuthenticationException || $e instanceof HttpResponseException
            || $e instanceof LedgerException || $e instanceof StaleDocument || $e instanceof NeedsConfirmation || $e instanceof IllegalTransition);
    }

    /** The reference of this error: made the first time it is asked for (when it is logged), the same afterwards. */
    public static function of(Throwable $e): string
    {
        self::$references ??= new WeakMap();

        return self::$references[$e] ??= strtoupper(bin2hex(random_bytes(4)));
    }
}
