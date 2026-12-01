<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\TestCase;

/** The health check names the release PHP is running, so a deploy can prove the new code is the code answering. */
final class ReleaseHeaderTest extends TestCase
{
    private string $file;

    protected function setUp(): void
    {
        parent::setUp();
        $this->file = base_path('RELEASE');
        $this->assertFileDoesNotExist($this->file, 'a RELEASE file is written only by the deploy');
        // /up renders Laravel's health page, compiled into storage/framework/views: there on a server (release.sh
        // makes it), not in a fresh checkout.
        // The config read the folder's real path when the app booted, before it existed: point it there again.
        is_dir(storage_path('framework/views')) || mkdir(storage_path('framework/views'), 0775, true);
        config(['view.compiled' => storage_path('framework/views')]);
    }

    protected function tearDown(): void
    {
        @unlink($this->file);
        parent::tearDown();
    }

    public function test_the_health_check_names_the_release(): void
    {
        file_put_contents($this->file, "07f1f13aaf84f965770e124f3efc60876e0ec906\n");

        $this->get('/up')->assertOk()->assertHeader('X-Release', '07f1f13aaf84f965770e124f3efc60876e0ec906');
    }

    public function test_only_the_health_check_names_it(): void
    {
        file_put_contents($this->file, "07f1f13aaf84f965770e124f3efc60876e0ec906\n");

        $this->getJson('/api/v1/companies')->assertUnauthorized()->assertHeaderMissing('X-Release');
    }

    public function test_no_release_file_or_a_strange_one_names_nothing(): void
    {
        $this->get('/up')->assertOk()->assertHeaderMissing('X-Release');

        file_put_contents($this->file, "<script>\n");
        $this->get('/up')->assertOk()->assertHeaderMissing('X-Release');
    }
}
