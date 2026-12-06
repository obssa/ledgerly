<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/130_journal_reference_and_versions.sql: journal numbers, journal currencies in requests, and journal versions. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('130_journal_reference_and_versions.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
