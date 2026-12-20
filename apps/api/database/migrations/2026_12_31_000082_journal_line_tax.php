<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/159_journal_line_tax.sql: a tax code on a manual journal's line, and the line that is its tax. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('159_journal_line_tax.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger columns are not rolled back. Restore from backup instead.');
    }
};
