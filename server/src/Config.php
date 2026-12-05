<?php
declare(strict_types=1);

namespace Iber;

// The configuration lives OUTSIDE the repo: iber-backend/config.php on the server (passwords), copied from config.example.php.
// A missing or wrong file stops the request with a logged 500 - the API never runs on guessed values.
final class Config
{
    /** @return array{base_path: string, allowed_origins: list<string>, cookie_secure: bool} */
    public static function load(string $file): array
    {
        if (!is_file($file)) {
            throw new \RuntimeException('config file missing: ' . $file);
        }
        $config = require $file;
        if (!is_array($config)) {
            throw new \RuntimeException('config file does not return an array: ' . $file);
        }

        $base = $config['base_path'] ?? null;
        if (!is_string($base) || !preg_match('~^/[A-Za-z0-9/_-]*$~', $base)) {
            throw new \RuntimeException('config base_path must be a path like "/api"');
        }

        $origins = $config['allowed_origins'] ?? null;
        if (!is_array($origins) || $origins === [] || !array_is_list($origins)) {
            throw new \RuntimeException('config allowed_origins must be a non-empty list');
        }
        foreach ($origins as $origin) {
            // scheme://host[:port] exactly as a browser sends it in the Origin header: no path, no trailing slash
            if (!is_string($origin) || !preg_match('~^https?://[a-z0-9.-]+(:[0-9]{1,5})?$~', $origin)) {
                throw new \RuntimeException('config allowed_origins: not an origin: ' . var_export($origin, true));
            }
        }

        $secure = $config['cookie_secure'] ?? true;
        if (!is_bool($secure)) {
            throw new \RuntimeException('config cookie_secure must be true or false');
        }

        return ['base_path' => $base, 'allowed_origins' => $origins, 'cookie_secure' => $secure] + $config;
    }

    /** The deployed version: the file VERSION next to bootstrap.php (written by the deploy), "dev" without it. */
    public static function version(string $backendDir): string
    {
        $file = $backendDir . '/VERSION';
        if (!is_file($file)) {
            return 'dev';
        }
        $version = trim((string) file_get_contents($file));
        if (!preg_match('~^[0-9A-Za-z._-]{1,40}$~', $version)) {
            throw new \RuntimeException('VERSION file holds no version');
        }
        return $version;
    }
}
