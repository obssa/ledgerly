<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/119_budgets.sql: budgets per account and period of a fiscal year, for budget vs actuals. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('119_budgets.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
