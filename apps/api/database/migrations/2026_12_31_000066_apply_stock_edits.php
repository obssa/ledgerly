<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/143_stock_edits.sql: the stock move an edit writes to take back a move names it (undoes_id), so the stock card lists an edited document once. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('143_stock_edits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
