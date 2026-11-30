<?php
declare(strict_types=1);
namespace App;

final class Flash {
    public static function put(string $type, string $message): void { $_SESSION['_flash'][] = ['type'=>$type, 'message'=>$message]; }
    public static function pull(): array { $items = $_SESSION['_flash'] ?? []; unset($_SESSION['_flash']); return $items; }
}
