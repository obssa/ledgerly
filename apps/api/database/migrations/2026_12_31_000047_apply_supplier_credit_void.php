<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/124_supplier_credit_void.sql: a supplier credit's applications reversed (an append-only table of reversals) when it is voided. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('124_supplier_credit_void.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
