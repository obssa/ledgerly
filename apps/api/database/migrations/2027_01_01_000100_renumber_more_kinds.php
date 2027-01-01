<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/177_renumber_more_kinds.sql: a posted expense or cash sale, and a sent quote or confirmed order, may take another number on the terms of 117. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('177_renumber_more_kinds.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
