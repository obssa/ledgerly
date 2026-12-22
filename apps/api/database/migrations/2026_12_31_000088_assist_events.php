<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/165_assist_events.sql: what the assistant was used for (a record prepared with it). */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('165_assist_events.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
