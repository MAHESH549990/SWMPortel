<?php
declare(strict_types=1);
namespace App;

final class Csrf {
    public static function token(): string { return $_SESSION['_csrf'] ??= bin2hex(random_bytes(32)); }
    public static function verify(mixed $token): void {
        if (!is_string($token) || !hash_equals(self::token(), $token)) { http_response_code(419); exit('Your session expired. Refresh and try again.'); }
    }
}
