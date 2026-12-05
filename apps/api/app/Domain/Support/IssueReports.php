<?php

declare(strict_types=1);

namespace App\Domain\Support;

use App\Domain\Files\FileType;
use App\Domain\Tenancy\Models\Company;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * Report an issue (schema 127): what a signed-in user sends about the page in front of them, and the files that go with
 * it. A screenshot (PNG, JPEG or WebP) and a voice message (WebM, Ogg or MP4 audio) are recognised by their first bytes,
 * 5 MB each at most, and kept like attachments (063): private storage outside the web root, under a random key, in the
 * company's folder (issues/), readable only by the API's user. The database records what each file is.
 */
final class IssueReports
{
    /** The address details a report keeps about where it was made, and how long each may be. */
    public const CONTEXT = ['heading' => 200, 'viewport' => 20, 'screen' => 20, 'pixel_ratio' => 10, 'browser' => 300, 'language' => 20,
        'time_zone' => 60, 'build' => 60, 'errors' => 0];

    /** Query parameters never kept in a report's page link: they may carry a one-time secret. */
    private const SECRET_PARAMS = ['token', 'code', 'signature', 'secret', 'password', 'key'];

    /** Offered to this company now: switched on for the testing phase, and not switched off in the company's settings. */
    public static function enabled(Company $company): bool
    {
        return (bool) config('issue_reports.enabled') && (bool) ($company->settings['issue_reports'] ?? true);
    }

    /**
     * The page as a path inside the app, without its secrets: "/invoices/…?tab=payments". Null when it is not a path
     * of this app (another site's address, a scheme, a backslash or spaces).
     */
    public static function cleanPath(string $path): ?string
    {
        $path = trim($path);
        if ($path === '' || $path[0] !== '/' || str_starts_with($path, '//') || preg_match('/[\s\x00-\x1F\x7F\\\\]/', $path) === 1 || mb_strlen($path) > 2000) {
            return null;
        }
        $hash = '';
        if (($h = strpos($path, '#')) !== false) {
            [$path, $hash] = [substr($path, 0, $h), substr($path, $h)];
        }
        $query = '';
        if (($q = strpos($path, '?')) !== false) {
            [$path, $query] = [substr($path, 0, $q), substr($path, $q + 1)];
        }
        $kept = array_filter(explode('&', $query), function (string $pair) {
            $name = strtolower(urldecode(explode('=', $pair, 2)[0]));

            return $pair !== '' && ! in_array($name, self::SECRET_PARAMS, true);
        });

        return $path . ($kept === [] ? '' : '?' . implode('&', $kept)) . $hash;
    }

    /**
     * Only the known details, as short text: whatever else the browser sent is dropped. "errors" is the page's last few
     * error messages (text only), to help find a fault.
     *
     * @return array<string, mixed>
     */
    public static function cleanContext(mixed $context): array
    {
        if (is_string($context)) {
            $context = json_decode($context, true);
        }
        if (! is_array($context)) {
            return [];
        }
        $kept = [];
        foreach (self::CONTEXT as $key => $max) {
            $value = $context[$key] ?? null;
            if ($key === 'errors') {
                $errors = array_values(array_filter(is_array($value) ? $value : [], 'is_string'));
                $errors = array_map(fn (string $e) => mb_substr(self::plain($e), 0, 300), array_slice($errors, -5));
                if ($errors !== []) {
                    $kept['errors'] = $errors;
                }
            } elseif (is_string($value) || is_int($value) || is_float($value)) {
                $text = mb_substr(self::plain((string) $value), 0, $max);
                if ($text !== '') {
                    $kept[$key] = $text;
                }
            }
        }

        return $kept;
    }

    public function path(string $companyId, string $key): string
    {
        return rtrim((string) config('attachments.root'), '/\\') . DIRECTORY_SEPARATOR . $companyId . DIRECTORY_SEPARATOR . 'issues' . DIRECTORY_SEPARATOR . $key;
    }

    /**
     * The file's bytes and type, when it is a screenshot (PNG, JPEG, WebP) or a voice message (WebM, Ogg, MP4 audio) of
     * 1 byte to 5 MB; refused otherwise, before anything is kept.
     *
     * @return array{0: string, 1: string}
     */
    public function check(string $kind, UploadedFile $file): array
    {
        $max = (int) config('issue_reports.max_bytes');
        $size = (int) $file->getSize();
        if (! $file->isValid() || $size < 1 || $size > $max) {
            throw ValidationException::withMessages([$kind => ['A file of 1 byte to ' . intdiv($max, 1024 * 1024) . ' MB.']]);
        }
        $bytes = (string) file_get_contents($file->getRealPath());
        $type = FileType::detect($bytes);
        if (! in_array($type, $kind === 'screenshot' ? FileType::IMAGES : FileType::AUDIO, true)) {
            throw ValidationException::withMessages([$kind => [$kind === 'screenshot' ? 'The screenshot is a PNG, JPEG or WebP picture.' : 'The voice message is a WebM, Ogg or MP4 recording.']]);
        }

        return [$bytes, (string) $type];
    }

    /**
     * Keeps a screenshot or a voice message with a report (or with the reporter's reopening, $eventId). Checked first,
     * written, then recorded; if the record is refused, the file is removed again.
     */
    public function store(string $companyId, string $reportId, ?string $eventId, string $kind, UploadedFile $file, string $userId, ?int $durationMs = null): string
    {
        [$bytes, $type] = $this->check($kind, $file);
        $key = bin2hex(random_bytes(20));
        $path = $this->path($companyId, $key);
        $folder = dirname($path);
        if (! is_dir($folder) && ! mkdir($folder, 0700, true) && ! is_dir($folder)) {
            throw new RuntimeException('The issue report folder could not be made.');
        }
        if (file_put_contents($path, $bytes, LOCK_EX) !== strlen($bytes)) {
            @unlink($path);
            throw new RuntimeException('The file could not be written.');
        }
        @chmod($path, 0600);

        $id = (string) Str::uuid7();
        try {
            DB::table('issue_report_files')->insert(['id' => $id, 'company_id' => $companyId, 'report_id' => $reportId, 'event_id' => $eventId, 'kind' => $kind,
                'content_type' => $type, 'size_bytes' => strlen($bytes), 'sha256' => hash('sha256', $bytes), 'storage_key' => $key,
                'duration_ms' => $kind === 'voice' && $durationMs !== null ? max(0, min($durationMs, 600000)) : null, 'created_by' => $userId]);
        } catch (\Throwable $e) {
            @unlink($path);   // nothing stays on disk that the database does not know
            throw $e;
        }

        return $id;
    }

    private static function plain(string $text): string
    {
        return trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $text));
    }
}
