<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/178_their_number_indexes.sql: the indexes a document is found by their number with, and a payment by its cheque number. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('178_their_number_indexes.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
