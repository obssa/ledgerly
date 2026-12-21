<?php

declare(strict_types=1);

return [
    /*
     * 164: VAT reverse charge on imported services. Built, and off until the company's tax adviser confirms the rule
     * (country-packs/ET.json rules.reverse_charge is marked unverified). While off, no reverse-charge rate can be made
     * or used on a document, and nothing about it shows.
     */
    'reverse_charge' => (bool) env('REVERSE_CHARGE_ENABLED', false),
];
