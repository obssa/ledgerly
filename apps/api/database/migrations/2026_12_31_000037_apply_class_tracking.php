<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/114_class_tracking.sql: QuickBooks' class on bank rules, and on recurring invoices with their location. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('114_class_tracking.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
