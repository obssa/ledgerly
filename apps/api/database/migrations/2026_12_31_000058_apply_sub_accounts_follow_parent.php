<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/135_sub_accounts_follow_parent.sql: a sub-account takes its main account's kind, and where it may sit. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('135_sub_accounts_follow_parent.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
