<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/129_account_currency_follows_parent.sql: a sub-account keeps its parent's currency. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('129_account_currency_follows_parent.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
