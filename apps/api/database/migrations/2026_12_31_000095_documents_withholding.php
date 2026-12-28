<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/172_documents_withholding.sql: withholding tax on expenses and cash sales. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('172_documents_withholding.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
