<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/131_bank_deposits.sql: bank deposits of payments waiting to be banked and other money. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('131_bank_deposits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
