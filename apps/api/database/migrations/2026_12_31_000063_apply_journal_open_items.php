<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/140_journal_open_items.sql: a manual journal line on accounts receivable or payable names a customer or supplier and is an open item of theirs. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('140_journal_open_items.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
