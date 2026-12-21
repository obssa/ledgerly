<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/164_reverse_charge.sql: VAT reverse charge on imported services (switched off until confirmed). */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('164_reverse_charge.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
