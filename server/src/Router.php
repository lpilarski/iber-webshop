<?php
declare(strict_types=1);

namespace Iber;

// Exact paths only (no patterns yet): "<method> <path>" -> handler. Unknown path = 404 JSON, known path with another method = 405 JSON.
final class Router
{
    /** @var array<string, array<string, callable>> path => method => handler */
    private array $routes = [];

    public function __construct(private readonly string $basePath)
    {
    }

    public function add(string $method, string $path, callable $handler): void
    {
        $this->routes[$path][strtoupper($method)] = $handler;
    }

    /** The path below the base ("/api/health" -> "/health"), or null when the request is not under the base at all. */
    public function localPath(string $uri): ?string
    {
        $path = parse_url($uri, PHP_URL_PATH);
        if (!is_string($path)) {
            return null;
        }
        $base = rtrim($this->basePath, '/');
        if ($path !== $base && !str_starts_with($path, $base . '/')) {
            return null;
        }
        $local = substr($path, strlen($base));
        return $local === '' ? '/' : $local;
    }

    public function dispatch(string $method, string $uri): void
    {
        $method = strtoupper($method);
        $path = $this->localPath($uri);
        if ($path === null || !isset($this->routes[$path])) {
            Http::send(404, ['ok' => false, 'error' => 'not_found']);
            return;
        }
        $handlers = $this->routes[$path];
        if (!isset($handlers[$method])) {
            Http::send(405, ['ok' => false, 'error' => 'method_not_allowed'], ['Allow' => implode(', ', array_keys($handlers))]);
            return;
        }
        $handlers[$method]();
    }
}
