<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/141_open_item_applications.sql: open items of journals applied to invoices, bills, payments and credits, and any one settlement un-applied. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('141_open_item_applications.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
