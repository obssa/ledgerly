<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/127_issue_reports.sql: Report an issue, with its files, its thread and the staff functions. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('127_issue_reports.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
