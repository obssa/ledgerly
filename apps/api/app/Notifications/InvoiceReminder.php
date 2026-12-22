<?php

declare(strict_types=1);

namespace App\Notifications;

use App\Domain\Assist\ReminderWording;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Module 2: a payment reminder to a customer, from the company (048). It names the invoice, what is still owed and
 * when it was due; replies go to the company's own email address when it has one.
 */
final class InvoiceReminder extends Notification
{
    public function __construct(
        public readonly string $company,
        public readonly ?string $replyTo,
        public readonly string $customer,
        public readonly string $number,
        public readonly string $currency,
        public readonly string $amountDue,
        public readonly ?string $dueDate,
        /** The assistant's stage (friendly, firm or final); friendly is the reminder as it always read. */
        public readonly string $stage = 'friendly',
        public readonly int $daysLate = 0,
    ) {
    }

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $words = ReminderWording::email($this->stage, $this->company, $this->number, $this->currency, $this->amountDue, $this->dueDate, $this->daysLate);
        $mail = (new MailMessage)->subject($words['subject'])->greeting("Dear {$this->customer},");
        foreach ($words['lines'] as $line) {
            $mail->line($line);
        }
        $mail->salutation("Kind regards,\n{$this->company}");

        return $this->replyTo ? $mail->replyTo($this->replyTo, $this->company) : $mail;
    }
}
