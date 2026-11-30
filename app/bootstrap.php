<?php
declare(strict_types=1);

define('APP_ROOT', dirname(__DIR__));
spl_autoload_register(static function (string $class): void {
    if (!str_starts_with($class, 'App\\')) return;
    $file = APP_ROOT . '/app/' . str_replace('\\', '/', substr($class, 4)) . '.php';
    if (is_file($file)) require $file;
});

App\Config::load(APP_ROOT . '/.env');
date_default_timezone_set('Asia/Kolkata');
ini_set('display_errors', App\Config::bool('APP_DEBUG') ? '1' : '0');
error_reporting(E_ALL);
set_exception_handler(static function (Throwable $error): void {
    error_log(sprintf('[SWM Portal] %s: %s in %s:%d', $error::class, $error->getMessage(), $error->getFile(), $error->getLine()));
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, sprintf("SWM Portal error: %s\n", $error->getMessage()));
        exit(1);
    }
    http_response_code(500);
    header('Content-Type: text/html; charset=UTF-8');
    echo '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Portal temporarily unavailable</title><link rel="stylesheet" href="/assets/app.css?v=5"><link rel="stylesheet" href="/assets/auth.css?v=5"><link rel="stylesheet" href="/assets/portal.css?v=2"><main class="error-page"><div class="login-heading-icon">!</div><div class="eyebrow">REQUEST COULD NOT BE COMPLETED</div><h1>We couldn’t load this page</h1><p>Please check that the database is running and its connection settings in <code>.env</code> are correct, then try again.</p><a class="primary-button error-link" href="/login">Return to sign in →</a></main></html>';
});

session_name('swm_portal_session');
session_set_cookie_params([
    'lifetime' => 0, 'path' => '/', 'domain' => '',
    'secure' => App\Config::bool('SESSION_SECURE_COOKIE'),
    'httponly' => true, 'samesite' => 'Lax'
]);
if (session_status() !== PHP_SESSION_ACTIVE) session_start();

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Permissions-Policy: camera=(self), geolocation=(self), microphone=()');
