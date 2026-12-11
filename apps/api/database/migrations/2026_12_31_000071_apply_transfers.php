<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/148_transfers.sql: a transfer between accounts gets a record of its own, with a number, versions and a void; those already posted are filled in. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('148_transfers.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
