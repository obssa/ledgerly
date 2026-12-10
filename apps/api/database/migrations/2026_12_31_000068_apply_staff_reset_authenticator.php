<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/145_staff_reset_authenticator.sql: support staff reset a lost authenticator, with a reason and a check, on record. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('145_staff_reset_authenticator.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
