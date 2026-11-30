<?php
declare(strict_types=1);
namespace App;

final class View {
    public static function e(mixed $value): string { return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
    public static function render(string $name, array $data = [], bool $layout = true): void {
        extract($data, EXTR_SKIP);
        $file = APP_ROOT . '/views/' . $name . '.php';
        if (!is_file($file)) { http_response_code(500); exit('View unavailable'); }
        if (!$layout) { require $file; return; }
        require APP_ROOT . '/views/layout.php';
    }
}
