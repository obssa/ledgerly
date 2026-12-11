<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/149_expense_edits.sql: a posted expense stays posted when it is saved again, so it is edited more than once and still voided. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('149_expense_edits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
