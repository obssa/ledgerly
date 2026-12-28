<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/169_credit_application_fx.sql: a credit applied across two rates books its exchange difference. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('169_credit_application_fx.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
