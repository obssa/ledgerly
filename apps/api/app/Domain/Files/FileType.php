<?php

declare(strict_types=1);

namespace App\Domain\Files;

/**
 * What a file is, by its first bytes: never by its name or the browser's word. Attachments (063) keep the documents
 * and pictures; issue reports (127) also keep a voice message, recorded in the browser (WebM or Ogg with Opus in Chrome
 * and Firefox, MP4 in Safari).
 */
final class FileType
{
    public const IMAGES = ['image/png', 'image/jpeg', 'image/webp'];

    public const AUDIO = ['audio/webm', 'audio/ogg', 'audio/mp4'];

    /** The type by the file's first bytes, or null when it is none of those kept. */
    public static function detect(string $bytes): ?string
    {
        return match (true) {
            str_starts_with($bytes, '%PDF-') => 'application/pdf',
            str_starts_with($bytes, "\x89PNG\r\n\x1a\n") => 'image/png',
            str_starts_with($bytes, "\xFF\xD8\xFF") => 'image/jpeg',
            strlen($bytes) >= 12 && substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP' => 'image/webp',
            str_starts_with($bytes, "\x1A\x45\xDF\xA3") => 'audio/webm',   // Matroska/WebM (EBML header)
            str_starts_with($bytes, 'OggS') => 'audio/ogg',
            strlen($bytes) >= 12 && substr($bytes, 4, 4) === 'ftyp' => 'audio/mp4',   // ISO base media: the recording Safari makes
            default => null,
        };
    }
}
