<?php
// Template of iber-backend/config.php. The real file is NEVER in the repo (it gets the database password in BACKEND-3b):
// copy this file to iber-backend/config.php on the server (outside public_html) and fill it in there.
declare(strict_types=1);

return [
    // URL path of the API: public_html/app/api/ on app.i-ber.de = "/api"
    'base_path' => '/api',

    // Origins (scheme://host[:port], no slash at the end) whose pages may send writes (POST / PUT / PATCH / DELETE)
    'allowed_origins' => ['https://app.i-ber.de'],

    // Session cookie only over HTTPS (keep true on the server)
    'cookie_secure' => true,

    // Database (from BACKEND-3b; not read yet). MariaDB on Cyberfolks listens on port 3308, NOT the usual MySQL port:
    // host and port come only from here, the code has no default for them.
    'db' => [
        'host' => '127.0.0.1',
        'port' => 3308,
        'name' => '',
        'user' => '',
        'password' => '',
    ],
];
