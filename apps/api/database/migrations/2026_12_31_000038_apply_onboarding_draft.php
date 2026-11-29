<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/115_onboarding_draft.sql: the company set-up form, kept as typed until the company is made. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('115_onboarding_draft.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
