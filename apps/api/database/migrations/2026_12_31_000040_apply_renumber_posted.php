<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/117_renumber_posted.sql: a posted document's number may change, kept in its history. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('117_renumber_posted.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
