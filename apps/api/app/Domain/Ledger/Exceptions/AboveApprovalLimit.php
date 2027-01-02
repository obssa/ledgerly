<?php

declare(strict_types=1);

namespace App\Domain\Ledger\Exceptions;

/**
 * A document above the company's approval limit, posted by the person who made it: someone else posts it. Its own
 * type in the 422 answer ("AboveApprovalLimit"), so a form can send the draft for approval in the same step instead
 * of only refusing.
 */
final class AboveApprovalLimit extends LedgerException
{
}
