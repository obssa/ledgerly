<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/150_acknowledged_edits.sql: a reconciled or matched entry is edited or reversed under an acknowledgement on record; ticks and matches are carried or released, on record. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('150_acknowledged_edits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
