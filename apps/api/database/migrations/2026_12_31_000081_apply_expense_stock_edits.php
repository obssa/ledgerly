<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/158_expense_stock_edits.sql: an expense's edit takes back the goods it bought, marked, as a bill's does. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('158_expense_stock_edits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
