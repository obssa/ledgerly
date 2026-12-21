<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/162_proof_of_delivery.sql: who received a delivery note's goods, when, and the signed copy. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('162_proof_of_delivery.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
