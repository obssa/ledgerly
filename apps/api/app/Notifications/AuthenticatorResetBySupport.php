<?php

declare(strict_types=1);

namespace App\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Support staff reset this person's authenticator (schema 145, SECURITY.md S8d): they are told at once, at the address
 * of their account. It carries no link and nothing that signs anyone in: the person signs in with their password as
 * always and sets the app up again. Whoever did not ask for it learns here that it happened.
 */
final class AuthenticatorResetBySupport extends Notification
{
    public function __construct(public readonly string $on)
    {
    }

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        $name = $notifiable instanceof \Illuminate\Notifications\AnonymousNotifiable
            ? (string) (array_values((array) $notifiable->routeNotificationFor('mail'))[0] ?? '')
            : (string) ($notifiable->name ?? '');

        return (new MailMessage)
            ->subject('The sign-in code for your Evenbooks account was reset')
            ->greeting($name === '' ? 'Hello,' : "Hello {$name},")
            ->line("The sign-in code for your Evenbooks account was reset by support on {$this->on}.")
            ->line('Your old authenticator app and recovery codes no longer work for Evenbooks, and every device was signed out.')
            ->line('Sign in with your password and set up your authenticator app again.')
            ->line('If you did not ask for this, change your password and tell us.');
    }
}
