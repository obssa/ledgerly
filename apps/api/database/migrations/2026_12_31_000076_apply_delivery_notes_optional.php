<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/153_delivery_notes_optional.sql: stock-moving delivery notes become a company setting, switched on for every company that already has one. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('153_delivery_notes_optional.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
