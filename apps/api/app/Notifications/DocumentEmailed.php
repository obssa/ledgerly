<?php

declare(strict_types=1);

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * A printed document sent by email from the company, with the document attached as a PDF file: a purchase order to
 * the supplier, a delivery note, a cash sale's receipt or a payment receipt to the customer. The email says what it
 * is in a few lines; the attachment is the document itself. Replies go to the company's own email address.
 */
final class DocumentEmailed extends Notification
{
    /** @param list<string> $lines what the email says about it, one line each */
    public function __construct(
        public readonly string $company,
        public readonly ?string $companyTin,
        public readonly ?string $replyTo,
        public readonly string $to,
        public readonly string $subject,
        public readonly array $lines,
        public readonly ?string $note,
        public readonly string $pdf,
        public readonly string $fileName,
        /** @var list<string> */ public readonly array $cc = [],
        /** @var list<string> */ public readonly array $bcc = [],
    ) {
    }

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $mail = (new MailMessage)->subject($this->subject)->greeting("Dear {$this->to},");
        if ($this->note) {
            $mail->line($this->note);
        }
        foreach ($this->lines as $line) {
            $mail->line($line);
        }
        $mail->line('It is attached as a PDF file.');
        $mail->attachData($this->pdf, $this->fileName, ['mime' => 'application/pdf']);
        $mail->salutation("Kind regards,\n{$this->company}" . ($this->companyTin ? "\nTIN {$this->companyTin}" : ''));
        if ($this->cc !== []) {
            $mail->cc($this->cc);
        }
        if ($this->bcc !== []) {
            $mail->bcc($this->bcc);
        }

        return $this->replyTo ? $mail->replyTo($this->replyTo, $this->company) : $mail;
    }
}
