<?php
declare(strict_types=1);
namespace App;

final class Auth {
    public static function user(): ?array { return $_SESSION['user'] ?? null; }
    public static function requireLogin(): void { if (!self::user()) Http::redirect('/login'); }
    public static function requireRole(string ...$roles): void {
        self::requireLogin();
        if (!in_array(self::user()['role'] ?? '', $roles, true)) { http_response_code(403); View::render('forbidden', ['title' => 'Access denied']); exit; }
    }
    public static function logout(): void {
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', ['expires' => time()-42000, 'path' => $p['path'], 'domain' => $p['domain'], 'secure' => $p['secure'], 'httponly' => $p['httponly'], 'samesite' => $p['samesite'] ?? 'Lax']);
        }
        session_destroy();
    }
}
