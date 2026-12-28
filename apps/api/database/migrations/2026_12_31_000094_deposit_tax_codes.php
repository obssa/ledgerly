<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/171_deposit_tax_codes.sql: a tax code on a bank deposit's other money, before or including tax. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('171_deposit_tax_codes.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
