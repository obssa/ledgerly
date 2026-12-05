<?php

declare(strict_types=1);

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Report an issue (127): support has answered a report. Fixed: the reporter is asked to check it and confirm or
 * reopen; declined: why; otherwise the reply. The link needs the reporter signed in, and shows only their own report.
 */
final class IssueReportUpdated extends Notification
{
    public function __construct(public readonly string $reportId, public readonly int $number, public readonly string $status, public readonly ?string $reply)
    {
    }

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $ref = "R-{$this->number}";
        $name = $notifiable instanceof \Illuminate\Notifications\AnonymousNotifiable
            ? (string) (array_values((array) $notifiable->routeNotificationFor('mail'))[0] ?? '')
            : (string) ($notifiable->name ?? '');
        $mail = (new MailMessage)->greeting($name === '' ? 'Hello,' : "Hello {$name},");

        $mail = match ($this->status) {
            'fixed' => $mail->subject("Your report {$ref} is fixed: please check it")
                ->line("Evenbooks support has fixed what you reported in {$ref}.")
                ->line('Please open the page again and check. Then confirm it is fixed, or reopen the report and say what is still wrong.'),
            'declined' => $mail->subject("Your report {$ref} was looked at")
                ->line("Evenbooks support looked at {$ref} and will not change it, for the reason below. You can close the report, or reopen it if you see it differently."),
            default => $mail->subject("A reply on your report {$ref}")
                ->line("Evenbooks support has replied on {$ref}."),
        };
        if ($this->reply !== null && trim($this->reply) !== '') {
            $mail = $mail->line('"' . trim($this->reply) . '"');
        }

        return $mail->action('Open the report', self::url($this->reportId))
            ->line('You get this email because you sent this report with Report an issue.');
    }

    public static function url(string $id): string
    {
        return rtrim((string) config('security.frontend_url'), '/') . '/issues/' . $id;
    }
}
