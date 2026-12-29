<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/176_line_tax_rate_of_company.sql: a line's tax rate is the company's own or one of its own country's. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('176_line_tax_rate_of_company.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
