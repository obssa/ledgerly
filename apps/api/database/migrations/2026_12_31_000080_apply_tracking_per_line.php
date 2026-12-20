<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/157_tracking_per_line.sql: companies tracking classes or locations one to each transaction track them on each line. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('157_tracking_per_line.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Settings moves are not rolled back. Restore from backup instead.');
    }
};
