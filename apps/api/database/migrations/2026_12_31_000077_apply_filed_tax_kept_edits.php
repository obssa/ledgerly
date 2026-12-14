<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/154_filed_tax_kept_edits.sql: an edit inside a filed tax return's period is taken when it leaves the return's tax as it was. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('154_filed_tax_kept_edits.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
