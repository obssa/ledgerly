<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/156_delivery_note_details.sql: a delivery note keeps its address, packages, weight, driver and vehicle, and none of them changes once recorded. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('156_delivery_note_details.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
