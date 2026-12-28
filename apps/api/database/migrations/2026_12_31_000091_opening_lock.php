<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/168_opening_lock.sql: the opening balances are locked once, for good. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('168_opening_lock.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
