<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/118_bill_reference_unique.sql: a supplier's bill number is one of a kind per supplier. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('118_bill_reference_unique.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
