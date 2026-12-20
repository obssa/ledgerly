<?php

declare(strict_types=1);

namespace App\Domain\Documents;

use App\Domain\Audit\AuditLogger;
use App\Domain\Sales\DocumentRecipients;
use App\Domain\Tenancy\Models\Company;
use App\Notifications\DocumentEmailed;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;

/**
 * Sends a printed document by email (DocumentEmailed): to the addresses DocumentRecipients chose, once every few
 * minutes per document, with an audit record of who it went to. What it is and what it says are the caller's.
 */
final class DocumentMailer
{
    public function __construct(private readonly AuditLogger $audit)
    {
    }

    /**
     * @param list<string> $lines what the email says about it
     * @return string where it went ("a@x.test, b@x.test")
     */
    public function send(
        Company $company,
        DocumentRecipients $who,
        string $name,
        string $subject,
        array $lines,
        ?string $note,
        string $pdf,
        string $fileName,
        string $action,
        string $subjectType,
        string $subjectId,
        string $userId,
        array $audit = [],
    ): string {
        if ($who->to === []) {
            throw ValidationException::withMessages(['to' => ["{$name} has no email address: type one to send it."]]);
        }
        $key = "document-email:{$subjectType}:{$subjectId}";
        if (RateLimiter::tooManyAttempts($key, 1)) {
            throw ValidationException::withMessages(['to' => ['It was sent a moment ago: wait a few minutes before sending it again.']]);
        }
        RateLimiter::hit($key, 300);

        Notification::route('mail', array_fill_keys($who->to, $name))->notify(new DocumentEmailed(
            company: (string) ($company->trading_name ?: $company->legal_name), companyTin: $company->tin ? (string) $company->tin : null,
            replyTo: $company->email ? (string) $company->email : null, to: $name, subject: $subject, lines: $lines, note: $note,
            pdf: $pdf, fileName: $fileName, cc: $who->cc, bcc: $who->bcc,
        ));
        $this->audit->record((string) $company->getKey(), $action, $subjectType, $subjectId, null, [...$who->forAudit(), ...$audit], userId: $userId);

        return $who->sentTo();
    }
}
