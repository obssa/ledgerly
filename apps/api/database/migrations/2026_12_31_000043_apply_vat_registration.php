<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/120_vat_registration.sql: the day a company's VAT registration takes effect. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('120_vat_registration.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
