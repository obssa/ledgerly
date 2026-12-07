<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/136_general_to_money_account.sql: a General asset account with entries may become a bank, wallet or cash account at the top of the chart. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('136_general_to_money_account.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
