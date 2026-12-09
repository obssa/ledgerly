<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/142_edits_replace.sql: an edit replaces an entry in place (status 'replaced', replaces_id, one number per standing entry), and earlier edits are restated once. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('142_edits_replace.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
