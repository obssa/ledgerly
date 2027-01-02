<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/182_deposit_out_of_scope.sql: a bank deposit's other money may be out of scope of tax, and then no line of it names a tax rate. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('182_deposit_out_of_scope.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
