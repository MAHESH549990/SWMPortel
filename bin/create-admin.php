<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/app/bootstrap.php';

use App\Database;

$name = trim($argv[1] ?? '');
$email = strtolower(trim($argv[2] ?? ''));
if ($name === '' || strlen($name) > 480 || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190) {
    fwrite(STDERR, "Usage: php bin/create-admin.php \"Full Name\" admin@example.org\n");
    exit(2);
}
$existingAdmin = Database::connection()->query("SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active'")->fetchColumn();
if ((int)$existingAdmin > 0) {
    fwrite(STDERR, "An active administrator already exists. Refusing to create another bootstrap administrator.\n");
    exit(1);
}
fwrite(STDOUT, "Choose an administrator password (12+ characters): ");
$password = rtrim((string)fgets(STDIN), "\r\n");
fwrite(STDOUT, "Confirm password: ");
$confirm = rtrim((string)fgets(STDIN), "\r\n");
if (strlen($password) < 12 || strlen($password) > 4096 || !hash_equals($password, $confirm)) {
    fwrite(STDERR, "Passwords must match and contain at least 12 characters.\n");
    exit(2);
}
$stmt = Database::connection()->prepare("INSERT INTO users (name,email,password_hash,role,status) VALUES (?,?,?,'admin','active')");
$stmt->execute([$name, $email, password_hash($password, PASSWORD_DEFAULT)]);
fwrite(STDOUT, "Administrator created. Sign in at /login and remove this script after bootstrap if you prefer.\n");
