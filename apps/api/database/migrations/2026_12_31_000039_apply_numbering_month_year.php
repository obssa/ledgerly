<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/116_numbering_month_year.sql: the month and year of the document in its number. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('116_numbering_month_year.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
