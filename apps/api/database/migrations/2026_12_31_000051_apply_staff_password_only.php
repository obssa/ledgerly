<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/128_staff_password_only.sql: a staff account may be set up without an authenticator. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('128_staff_password_only.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
