<?php
declare(strict_types=1);

namespace Iber;

// Checks for every request that changes something (POST, PUT, PATCH, DELETE), in this order:
//   1. Origin header present and one of config allowed_origins (a page of another site cannot write in the user's name);
//   2. Content-Type application/json (an HTML form of another site cannot send that without CORS, which the API never allows);
//   3. CSRF token: header X-CSRF-Token equal to the token in the PHP session (GET /api/csrf hands it out).
// There are no user sessions yet (BACKEND-3c); the token already lives in the same PHP session they will use.
final class Guard
{
    public const SESSION_NAME = 'iber_sid';

    public static function isSafeMethod(string $method): bool
    {
        return in_array(strtoupper($method), ['GET', 'HEAD', 'OPTIONS'], true);
    }

    /** Session settings for this request only; the session itself starts only when a token is needed. */
    public static function configureSession(string $dir, array $config): void
    {
        if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) {
            throw new \RuntimeException('cannot create the session folder');
        }
        ini_set('session.save_path', $dir);
        ini_set('session.name', self::SESSION_NAME);
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_cookies', '1');
        ini_set('session.use_only_cookies', '1');
        ini_set('session.use_trans_sid', '0');
        ini_set('session.cache_limiter', '');
        ini_set('session.gc_maxlifetime', '7200');
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => $config['base_path'],
            'secure' => $config['cookie_secure'],
            'httponly' => true,
            'samesite' => 'Strict',
        ]);
    }

    /** The CSRF token of this session; starts the session (and creates the token) when there is none. */
    public static function csrfToken(): string
    {
        self::startSession();
        if (!isset($_SESSION['csrf']) || !is_string($_SESSION['csrf'])) {
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
        }
        return $_SESSION['csrf'];
    }

    /**
     * null = the write may go on; otherwise [status, error code] for the JSON answer.
     * @param array<string, mixed> $server $_SERVER @param list<string> $allowedOrigins
     * @return array{0: int, 1: string}|null
     */
    public static function checkWrite(array $server, array $allowedOrigins): ?array
    {
        $origin = $server['HTTP_ORIGIN'] ?? null;
        if (!is_string($origin) || $origin === '') {
            return [403, 'origin_missing'];
        }
        if (!in_array($origin, $allowedOrigins, true)) {
            return [403, 'origin_denied'];
        }

        $type = $server['CONTENT_TYPE'] ?? ($server['HTTP_CONTENT_TYPE'] ?? '');
        $mediaType = strtolower(trim(explode(';', is_string($type) ? $type : '', 2)[0]));
        if ($mediaType !== 'application/json') {
            return [415, 'json_required'];
        }

        $sent = $server['HTTP_X_CSRF_TOKEN'] ?? null;
        if (!is_string($sent) || $sent === '') {
            return [403, 'csrf_missing'];
        }
        // no session cookie = no token was ever handed out to this client; do not create a session for it
        if (!isset($_COOKIE[self::SESSION_NAME])) {
            return [403, 'csrf_invalid'];
        }
        self::startSession();
        $known = $_SESSION['csrf'] ?? null;
        if (!is_string($known) || !hash_equals($known, $sent)) {
            return [403, 'csrf_invalid'];
        }
        return null;
    }

    private static function startSession(): void
    {
        if (session_status() !== PHP_SESSION_ACTIVE && !session_start()) {
            throw new \RuntimeException('session_start failed');
        }
    }
}
