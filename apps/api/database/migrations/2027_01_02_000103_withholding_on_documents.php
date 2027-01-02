<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/180_withholding_on_documents.sql: withholding as lines of a bill, an invoice and their credits. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('180_withholding_on_documents.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
