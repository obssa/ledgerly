<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/151_main_warehouse.sql: every company has a main warehouse, the one a document with stock lines takes when none is named. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('151_main_warehouse.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
