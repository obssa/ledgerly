<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/133_money_sub_accounts.sql: a sub-account of a bank, wallet or cash account is of its kind. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('133_money_sub_accounts.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
