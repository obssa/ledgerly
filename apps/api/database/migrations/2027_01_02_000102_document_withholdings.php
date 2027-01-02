<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/179_document_withholdings.sql: withholding as lines of an expense or a cash sale. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('179_document_withholdings.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
