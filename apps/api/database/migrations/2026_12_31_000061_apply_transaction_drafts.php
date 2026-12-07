<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/138_transaction_drafts.sql: journals, deposits, payments, refunds and transfers kept as drafts until they are posted. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('138_transaction_drafts.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
