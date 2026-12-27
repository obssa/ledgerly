<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/174_report_filter_indexes.sql: the indexes the reports' Filter bar looks things up by. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('174_report_filter_indexes.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
