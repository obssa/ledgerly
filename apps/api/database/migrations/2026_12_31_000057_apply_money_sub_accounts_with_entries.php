<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/134_money_sub_accounts_with_entries.sql: a bank sub-account with entries takes the kind too. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('134_money_sub_accounts_with_entries.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
