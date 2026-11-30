<?php
declare(strict_types=1);
namespace App;

final class Config {
    private static array $values = [];
    public static function load(string $file): void {
        if (!is_file($file)) return;
        foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $line) {
            $line = trim($line);
            if ($line === '' || str_starts_with($line, '#') || !str_contains($line, '=')) continue;
            [$key, $value] = explode('=', $line, 2);
            $key = trim($key); $value = trim(trim($value), "\"'");
            if ($key !== '' && getenv($key) === false) self::$values[$key] = $value;
        }
    }
    public static function get(string $key, ?string $default = null): ?string {
        $environment = getenv($key);
        return $environment === false || $environment === '' ? (self::$values[$key] ?? $default) : $environment;
    }
    public static function bool(string $key, bool $default = false): bool {
        return filter_var(self::get($key, $default ? 'true' : 'false'), FILTER_VALIDATE_BOOLEAN);
    }
}
