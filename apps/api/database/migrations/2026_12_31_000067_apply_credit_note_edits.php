<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/144_credit_note_edits.sql: an edited credit note takes its returned goods back once, and the move that does it is marked. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('144_credit_note_edits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
