<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/126_scheduler_skips_archived.sql: recurring journals and invoices and scheduled reports skip archived companies. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('126_scheduler_skips_archived.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
