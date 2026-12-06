<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/132_purchase_requisition_lines.sql: numbered requisitions with drafts, a supplier and purchase lines. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('132_purchase_requisition_lines.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
