<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/167_bill_line_accounts.sql: a supplier's usual account follows what a bill's line may use. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('167_bill_line_accounts.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
