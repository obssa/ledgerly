<?php

declare(strict_types=1);

namespace App\Domain\Assist;

/**
 * The words of a payment reminder in three stages (the assistant, step 10): friendly, firm and final. Friendly is the
 * reminder as it always read. Firm asks for payment this week; final asks for it within seven days and says further
 * orders may be held. None of them threatens legal action or charges: that is the company's own decision, not the
 * software's. The person reads the words before sending; nothing is sent from here.
 */
final class ReminderWording
{
    public const STAGES = ['friendly', 'firm', 'final'];

    /** The stage for an invoice this many days late: friendly to 30 days, firm to 60, then final. */
    public static function stageFor(int $daysLate): string
    {
        return $daysLate <= 30 ? 'friendly' : ($daysLate <= 60 ? 'firm' : 'final');
    }

    /**
     * The email reminding of one invoice.
     *
     * @return array{subject: string, lines: list<string>}
     */
    public static function email(string $stage, string $company, string $number, string $currency, string $amount, ?string $dueDate, int $daysLate): array
    {
        $due = $dueDate ? ", which was due on {$dueDate}" : '';
        $late = $daysLate === 1 ? '1 day' : "{$daysLate} days";
        [$subject, $lines] = match ($stage) {
            'firm' => ["Overdue: invoice {$number} from {$company}", [
                "Our records show that {$currency} {$amount} on invoice {$number}{$due}, is now {$late} overdue.",
                'Please arrange payment this week, or reply to let us know when it will be paid.',
            ]],
            'final' => ["Final reminder: invoice {$number} from {$company}", [
                "{$currency} {$amount} on invoice {$number}{$due}, is now {$late} overdue.",
                'Please pay it within seven days, or contact us today to agree a date. Until it is settled, we may have to hold further orders.',
            ]],
            default => ["Payment reminder: invoice {$number} from {$company}", [
                "This is a reminder that {$currency} {$amount} is still owed on invoice {$number} from {$company}" . ($dueDate ? ", which was due on {$dueDate}." : '.'),
            ]],
        };
        $lines[] = 'If you have already paid, thank you, and please ignore this message.';

        return ['subject' => $subject, 'lines' => $lines];
    }

    /**
     * A WhatsApp message about all a customer's overdue invoices, for the person to read and send from their phone.
     *
     * @param  list<array{number: string, due: ?string}>  $invoices  the oldest first; at most five are named
     */
    public static function whatsapp(string $stage, string $company, string $customer, string $currency, string $total, array $invoices): string
    {
        $named = array_map(fn (array $i) => $i['number'] . ($i['due'] ? " (due {$i['due']})" : ''), array_slice($invoices, 0, 5));
        $more = count($invoices) > 5 ? ' and ' . (count($invoices) - 5) . ' more' : '';
        $which = (count($invoices) === 1 ? 'invoice ' : 'invoices ') . implode(', ', $named) . $more;
        $ask = match ($stage) {
            'firm' => 'Please arrange payment this week, or let us know when it will be paid.',
            'final' => 'Please pay within seven days, or call us today to agree a date. Until it is settled, we may have to hold further orders.',
            default => 'If you have already paid, thank you, and please ignore this message.',
        };

        return "Dear {$customer}, this is {$company}. {$currency} {$total} is overdue on {$which}. {$ask}";
    }
}
