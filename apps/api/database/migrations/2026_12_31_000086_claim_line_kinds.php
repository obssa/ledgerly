<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/163_claim_line_kinds.sql: mileage and daily allowance lines on expense claims. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('163_claim_line_kinds.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
