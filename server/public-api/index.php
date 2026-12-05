<?php
// public_html/app/api/index.php on the server: the ONLY public PHP file of the backend. All code, the configuration
// (passwords), sessions and the log are in ~/domains/i-ber.de/iber-backend/, outside public_html (api -> app -> public_html -> i-ber.de).
declare(strict_types=1);

ini_set('display_errors', '0');

const IBER_BACKEND_DIR = __DIR__ . '/../../../iber-backend';

require IBER_BACKEND_DIR . '/bootstrap.php';
