<?php
declare(strict_types=1);
namespace App;
use PDO;

final class Database {
    private static ?PDO $pdo = null;
    public static function connection(): PDO {
        if (self::$pdo) return self::$pdo;
        $host = Config::get('DB_HOST', '127.0.0.1');
        $port = Config::get('DB_PORT', '3306');
        $name = Config::get('DB_NAME', 'swm_portal');
        $options = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ];
        $sslCa = trim((string)Config::get('DB_SSL_CA', ''));
        if ($sslCa !== '') {
            if (!is_file($sslCa) || !defined('PDO::MYSQL_ATTR_SSL_CA')) {
                throw new \RuntimeException('DB_SSL_CA must point to a readable CA certificate and PDO MySQL SSL support must be enabled.');
            }
            $options[constant('PDO::MYSQL_ATTR_SSL_CA')] = $sslCa;
            if (defined('PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT')) {
                $options[constant('PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT')] = true;
            }
        }
        self::$pdo = new PDO("mysql:host={$host};port={$port};dbname={$name};charset=utf8mb4", Config::get('DB_USER', ''), Config::get('DB_PASS', ''), $options);
        return self::$pdo;
    }
}
