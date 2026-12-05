<?php
// The routes of the API, below config base_path ("/api"). BACKEND-3a: only health and the CSRF token, no database.
declare(strict_types=1);

namespace Iber;

return static function (Router $router, array $config): void {
    // Is the API up, and which version. Nothing else: no PHP version, no paths, no settings (those are for check-env.php).
    $router->add('GET', '/health', static function (): void {
        Http::send(200, ['ok' => true, 'version' => Config::version(BACKEND_DIR)]);
    });

    // The CSRF token for the X-CSRF-Token header of every write (POST / PUT / PATCH / DELETE); starts the PHP session.
    $router->add('GET', '/csrf', static function (): void {
        Http::send(200, ['ok' => true, 'csrf' => Guard::csrfToken()]);
    });
};
