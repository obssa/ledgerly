<?php

declare(strict_types=1);

/*
 * The balance sheet's groups, in the order they are shown: assets (current, then fixed, then other), liabilities
 * (current, then long-term), equity. An account goes in the group of its top parent, so a sub-account always sits under
 * its parent: first by its system key, then by its kind (accounts.subtype), else in its type's `default` group.
 * The financial health ratios (FinancialStatements::health) count current assets and liabilities the same way.
 */
return [
    'layout' => [
        ['key' => 'assets', 'label' => 'Assets', 'type' => 'asset', 'children' => [
            ['key' => 'current_assets', 'label' => 'Current assets', 'children' => [
                ['key' => 'bank_and_cash', 'label' => 'Bank and cash', 'subtypes' => ['bank', 'cash', 'mobile_money']],
                ['key' => 'accounts_receivable', 'label' => 'Accounts receivable', 'subtypes' => ['receivable'], 'system_keys' => ['doubtful_debts_allowance']],
                ['key' => 'other_current_assets', 'label' => 'Other current assets', 'default' => true],
            ]],
            ['key' => 'fixed_assets', 'label' => 'Fixed assets', 'subtypes' => ['fixed_asset', 'contra_asset']],
            ['key' => 'other_assets', 'label' => 'Other assets', 'subtypes' => ['deposit']],
        ]],
        ['key' => 'liabilities', 'label' => 'Liabilities', 'type' => 'liability', 'children' => [
            ['key' => 'current_liabilities', 'label' => 'Current liabilities', 'children' => [
                ['key' => 'accounts_payable', 'label' => 'Accounts payable', 'subtypes' => ['payable']],
                ['key' => 'other_current_liabilities', 'label' => 'Other current liabilities', 'default' => true],
            ]],
            ['key' => 'long_term_liabilities', 'label' => 'Long-term liabilities', 'subtypes' => ['loan']],
        ]],
        ['key' => 'equity', 'label' => 'Equity', 'type' => 'equity', 'default' => true],
    ],
];
