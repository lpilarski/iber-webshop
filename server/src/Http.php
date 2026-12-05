<?php
declare(strict_types=1);

namespace Iber;

// Every answer of the API goes through send(): one JSON body and the same safety headers on every status, errors included.
final class Http
{
    /** Headers on every answer (also 404 / 405 / 500). no-store: answers carry prices and personal data later, no cache may keep them. */
    public const HEADERS = [
        'Content-Type' => 'application/json; charset=utf-8',
        'Cache-Control' => 'no-store',
        'X-Content-Type-Options' => 'nosniff',
        'Referrer-Policy' => 'no-referrer',
        'Content-Security-Policy' => "default-src 'none'; frame-ancestors 'none'",
    ];

    private static bool $sent = false;

    /** @param array<string, mixed> $body @param array<string, string> $extraHeaders */
    public static function send(int $status, array $body, array $extraHeaders = []): void
    {
        if (self::$sent) {
            return;
        }
        // encoded before $sent is set: a body that cannot be encoded throws, and the 500 after it can still be sent
        $json = json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        self::$sent = true;
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        if (!headers_sent()) {
            http_response_code($status);
            header_remove('X-Powered-By');
            foreach (self::HEADERS + $extraHeaders as $name => $value) {
                header($name . ': ' . $value);
            }
        }
        echo $json;
    }

    /** 500 without any detail: what went wrong is only in the log (bootstrap's exception handler wrote it). */
    public static function serverError(): void
    {
        self::send(500, ['ok' => false, 'error' => 'server_error']);
    }
}
