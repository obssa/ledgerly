<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/160_balance_visibility.sql: who sees an account's balance when choosing it. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('160_balance_visibility.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Access rules are not rolled back. Restore from backup instead.');
    }
};
