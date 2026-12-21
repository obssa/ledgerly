<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/161_order_deposits.sql: a deposit taken against a sales order. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('161_order_deposits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
