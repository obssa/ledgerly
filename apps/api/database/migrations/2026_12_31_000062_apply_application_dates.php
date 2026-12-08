<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/139_application_dates.sql: payment allocations and credit applications dated, and the log of them (open items as at a date). */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('139_application_dates.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
