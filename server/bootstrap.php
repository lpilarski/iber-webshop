<?php
// Entry of the iBer backend (BACKEND-3a). On the server this folder is ~/domains/i-ber.de/iber-backend/, outside public_html;
// the only public file is public_html/app/api/index.php (server/public-api/index.php in the repo), which requires this file.
// The account-wide PHP settings in DirectAdmin are shared with the WordPress site and are never changed: everything the backend
// needs (errors, log, sessions, time limit) is set here, for this request only.
declare(strict_types=1);

namespace Iber;

const BACKEND_DIR = __DIR__;

// Errors never reach the client: display off first, everything to our own log outside public_html.
ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('log_errors', '1');
ini_set('html_errors', '0');
// no argument values in logged stack traces (from BACKEND-3b a database password would be one)
ini_set('zend.exception_ignore_args', '1');
error_reporting(E_ALL);
@mkdir(BACKEND_DIR . '/log', 0700, true);
ini_set('error_log', BACKEND_DIR . '/log/php-error.log');
ini_set('max_execution_time', '30');
set_time_limit(30);

// Anything printed by accident (a notice, a stray echo) is dropped: the answer is always one JSON body from Http::send.
ob_start();

require_once BACKEND_DIR . '/src/Http.php';
require_once BACKEND_DIR . '/src/Router.php';
require_once BACKEND_DIR . '/src/Guard.php';
require_once BACKEND_DIR . '/src/Config.php';

// A warning or notice is a bug: turn it into an exception, so it ends in a logged 500 instead of a half-right answer.
set_error_handler(static function (int $severity, string $message, string $file, int $line): bool {
    if (!(error_reporting() & $severity)) {
        return false;
    }
    throw new \ErrorException($message, 0, $severity, $file, $line);
});

set_exception_handler(static function (\Throwable $e): void {
    error_log('iber-backend: ' . get_class($e) . ': ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine()
        . "\n" . $e->getTraceAsString());
    Http::serverError();
});

// A fatal error (out of memory, time limit) skips the exception handler; PHP logs it itself, the client still gets JSON.
register_shutdown_function(static function (): void {
    $err = error_get_last();
    if ($err !== null && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR], true)) {
        Http::serverError();
    }
});

$config = Config::load(BACKEND_DIR . '/config.php');

Guard::configureSession(BACKEND_DIR . '/sessions', $config);

$router = new Router($config['base_path']);
(require BACKEND_DIR . '/routes.php')($router, $config);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$uri = $_SERVER['REQUEST_URI'] ?? '/';

// Every request that changes something passes the guard BEFORE any route is looked up: no handler sees an unchecked write.
if (!Guard::isSafeMethod($method)) {
    $refusal = Guard::checkWrite($_SERVER, $config['allowed_origins']);
    if ($refusal !== null) {
        Http::send($refusal[0], ['ok' => false, 'error' => $refusal[1]]);
        return;
    }
}

$router->dispatch($method, $uri);
