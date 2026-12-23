<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/166_assist_questions.sql: questions the assistant could not answer, kept 90 days for the guide. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('166_assist_questions.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
