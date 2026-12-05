<?php
// php iber-backend/bin/check-env.php - does this PHP have what the backend needs? One line per check ("ok" / "missing"),
// exit 1 when anything is missing. Command line only (cron or local), never through the web.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit(1);
}

$checks = [
    'PHP >= 8.4 (' . PHP_VERSION . ')' => PHP_VERSION_ID >= 80400,
];
foreach (['pdo_mysql', 'sodium', 'openssl', 'mbstring', 'intl'] as $extension) {
    $checks['extension ' . $extension] = extension_loaded($extension);
}
$checks['password_hash Argon2id'] = (static function (): bool {
    if (!defined('PASSWORD_ARGON2ID')) {
        return false;
    }
    $hash = password_hash('check-env', PASSWORD_ARGON2ID);
    return is_string($hash) && str_starts_with($hash, '$argon2id$') && password_verify('check-env', $hash);
})();

$missing = 0;
foreach ($checks as $name => $ok) {
    echo ($ok ? 'ok      ' : 'missing ') . $name . PHP_EOL;
    $missing += $ok ? 0 : 1;
}
echo $missing === 0 ? 'ALL OK' . PHP_EOL : $missing . ' MISSING' . PHP_EOL;
exit($missing === 0 ? 0 : 1);
