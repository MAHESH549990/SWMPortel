<?php
declare(strict_types=1);

// Let PHP's built-in development server serve real public assets directly.
// Without this, requests for CSS and images are sent through this page router.
if (PHP_SAPI === 'cli-server') {
    $requestPath = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');
    $publicRoot = realpath(__DIR__);
    $requestedFile = realpath(__DIR__ . DIRECTORY_SEPARATOR . ltrim($requestPath, '/\\'));
    if ($publicRoot && $requestedFile && is_file($requestedFile)
        && str_starts_with($requestedFile, $publicRoot . DIRECTORY_SEPARATOR)) {
        return false;
    }
}

require dirname(__DIR__) . '/app/bootstrap.php';

use App\Auth;
use App\Csrf;
use App\Database;
use App\Flash;
use App\Http;
use App\View;

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if ($method === 'POST') {
    Csrf::verify($_POST['_csrf'] ?? null);
    if ($path === '/login') {
        $email = trim((string)($_POST['email'] ?? ''));
        $password = (string)($_POST['password'] ?? '');
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || $password === '' || strlen($password) > 4096) {
            Flash::put('error', 'Enter your work email and password.');
            Http::redirect('/login');
        }
        $ipHash = hash('sha256', (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown'));
        $attempts = Database::connection()->prepare('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND ip_hash = ? AND attempted_at > (NOW() - INTERVAL 15 MINUTE)');
        $attempts->execute([$email, $ipHash]);
        if ((int)$attempts->fetchColumn() >= 8) {
            Flash::put('error', 'Too many sign-in attempts. Please wait 15 minutes before trying again.');
            Http::redirect('/login');
        }
        $stmt = Database::connection()->prepare('SELECT id, name, email, password_hash, role, status FROM users WHERE email = ? LIMIT 1');
        $stmt->execute([$email]);
        $user = $stmt->fetch();
        if (!$user || !password_verify($password, $user['password_hash'])) {
            // Same response for unknown users and incorrect passwords.
            $record = Database::connection()->prepare('INSERT INTO login_attempts (email, ip_hash) VALUES (?, ?)');
            $record->execute([$email, $ipHash]);
            Flash::put('error', 'The email or password was not recognized.');
            Http::redirect('/login');
        }
        if ($user['status'] !== 'active') {
            Flash::put('error', $user['status'] === 'pending' ? 'Your access request is awaiting administrator approval.' : 'This account is currently disabled. Contact your administrator.');
            Http::redirect('/login');
        }
        $clearAttempts = Database::connection()->prepare('DELETE FROM login_attempts WHERE email = ? AND ip_hash = ?');
        $clearAttempts->execute([$email, $ipHash]);
        if (password_needs_rehash($user['password_hash'], PASSWORD_DEFAULT)) {
            $update = Database::connection()->prepare('UPDATE users SET password_hash = ? WHERE id = ?');
            $update->execute([password_hash($password, PASSWORD_DEFAULT), $user['id']]);
        }
        session_regenerate_id(true);
        $_SESSION['user'] = ['id' => (int)$user['id'], 'name' => $user['name'], 'email' => $user['email'], 'role' => $user['role']];
        Flash::put('success', 'Welcome back, ' . $user['name'] . '.');
        Http::redirect('/dashboard');
    }
    if ($path === '/signup') {
        $name = trim((string)($_POST['name'] ?? ''));
        $email = strtolower(trim((string)($_POST['email'] ?? '')));
        $password = (string)($_POST['password'] ?? '');
        $confirm = (string)($_POST['password_confirmation'] ?? '');
        if ($name === '' || strlen($name) > 480 || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 190
            || strlen($password) < 12 || strlen($password) > 4096 || !hash_equals($password, $confirm)) {
            Flash::put('error', 'Enter a valid name and email, use a password of at least 12 characters, and make both passwords match.');
            Http::redirect('/signup');
        }
        $existing = Database::connection()->prepare('SELECT id FROM users WHERE email = ? LIMIT 1');
        $existing->execute([$email]);
        if ($existing->fetch()) {
            Flash::put('error', 'An account request for that email already exists. Contact your administrator if you need help.');
            Http::redirect('/signup');
        }
        $create = Database::connection()->prepare("INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, 'client', 'pending')");
        $create->execute([$name, $email, password_hash($password, PASSWORD_DEFAULT)]);
        Flash::put('success', 'Your account request was received. An administrator must approve it before you can sign in.');
        Http::redirect('/login');
    }
    if ($path === '/admin/users/activate') {
        Auth::requireRole('admin');
        $userId = filter_var($_POST['user_id'] ?? null, FILTER_VALIDATE_INT);
        if (!$userId) { Flash::put('error', 'Select a valid account.'); Http::redirect('/admin'); }
        $activate = Database::connection()->prepare("UPDATE users SET status = 'active' WHERE id = ? AND status = 'pending'");
        $activate->execute([$userId]);
        Flash::put($activate->rowCount() ? 'success' : 'error', $activate->rowCount() ? 'Account approved.' : 'That account could not be approved.');
        Http::redirect('/admin');
    }
    if ($path === '/admin/clients/status') {
        Auth::requireRole('admin');
        $userId = filter_var($_POST['user_id'] ?? null, FILTER_VALIDATE_INT);
        $status = (string)($_POST['status'] ?? '');
        if (!$userId || !in_array($status, ['active', 'disabled'], true)) {
            Flash::put('error', 'Choose a valid client account status.');
            Http::redirect('/admin/clients');
        }
        $update = Database::connection()->prepare("UPDATE users SET status = ? WHERE id = ? AND role = 'client'");
        $update->execute([$status, $userId]);
        Flash::put($update->rowCount() ? 'success' : 'error', $update->rowCount() ? 'Client account updated.' : 'No client account was changed.');
        Http::redirect('/admin/clients/' . $userId);
    }
    if ($path === '/logout') {
        Auth::logout();
        Flash::put('success', 'You have been securely signed out.');
        Http::redirect('/login');
    }
    http_response_code(404);
    exit('Not found');
}

if ($path === '/login') {
    if (Auth::user()) Http::redirect('/dashboard');
    View::render('login', ['title' => 'Sign in']);
    exit;
}
if ($path === '/signup') {
    if (Auth::user()) Http::redirect('/dashboard');
    View::render('signup', ['title' => 'Request an account']);
    exit;
}
if ($path === '/health') {
    header('Content-Type: application/json');
    try { Database::connection()->query('SELECT 1'); echo json_encode(['status' => 'ok']); }
    catch (Throwable) { http_response_code(503); echo json_encode(['status' => 'unavailable']); }
    exit;
}

Auth::requireLogin();
if ($path === '/' || $path === '/dashboard') {
    View::render('dashboard', ['title' => 'Overview']);
    exit;
}
if ($path === '/admin') {
    Auth::requireRole('admin');
    View::render('admin', ['title' => 'Administration']);
    exit;
}
if ($path === '/admin/clients') {
    Auth::requireRole('admin');
    $search = trim((string)($_GET['q'] ?? ''));
    $filter = (string)($_GET['status'] ?? 'all');
    if (!in_array($filter, ['all', 'active', 'pending', 'disabled'], true)) $filter = 'all';
    $sql = "SELECT id, name, email, status, created_at FROM users WHERE role = 'client'";
    $params = [];
    if ($filter !== 'all') { $sql .= ' AND status = ?'; $params[] = $filter; }
    if ($search !== '') { $sql .= ' AND (name LIKE ? OR email LIKE ?)'; $like = '%' . $search . '%'; $params[] = $like; $params[] = $like; }
    $sql .= ' ORDER BY created_at DESC LIMIT 200';
    $stmt = Database::connection()->prepare($sql);
    $stmt->execute($params);
    $clients = $stmt->fetchAll();
    View::render('clients', ['title' => 'Client directory', 'clients' => $clients, 'search' => $search, 'filter' => $filter]);
    exit;
}
if (preg_match('#^/admin/clients/(\d+)$#', $path, $match)) {
    Auth::requireRole('admin');
    $stmt = Database::connection()->prepare("SELECT id, name, email, role, status, created_at, updated_at FROM users WHERE id = ? AND role = 'client' LIMIT 1");
    $stmt->execute([(int)$match[1]]);
    $client = $stmt->fetch();
    if (!$client) { http_response_code(404); View::render('not-found', ['title' => 'Client not found']); exit; }
    View::render('client-detail', ['title' => 'Client account', 'client' => $client]);
    exit;
}
http_response_code(404);
View::render('not-found', ['title' => 'Page not found']);
