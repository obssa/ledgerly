<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/155_cash_sale_edits.sql: a posted cash sale stays posted when it is saved again, so it is edited more than once and still voided, and its edit takes back its goods marked. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('155_cash_sale_edits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
