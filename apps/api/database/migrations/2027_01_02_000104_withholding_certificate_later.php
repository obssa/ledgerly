<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/181_withholding_certificate_later.sql: a posted invoice, bill, expense or cash sale with tax withheld takes its certificate number, on the terms of a renumber (117). */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('181_withholding_certificate_later.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
