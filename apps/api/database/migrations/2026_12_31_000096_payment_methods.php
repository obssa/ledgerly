<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/173_payment_methods.sql: payment methods of the company's own, each working like a built-in kind. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('173_payment_methods.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
