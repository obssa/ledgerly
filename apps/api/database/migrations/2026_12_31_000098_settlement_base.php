<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/175_settlement_base.sql: each part that settles a document keeps what it moved in the company's currency. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('175_settlement_base.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
