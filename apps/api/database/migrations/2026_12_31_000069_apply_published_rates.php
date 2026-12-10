<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/146_published_rates.sql: exchange rates as their sources publish them, read by every company and written only by the scheduled import. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('146_published_rates.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
