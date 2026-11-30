<?php
$user = App\Auth::user();
$flashes = App\Flash::pull();
$currentPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f6f7f6"><title><?= App\View::e($title ?? 'Portal') ?> · SWM Portal</title>
  <link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/app.css?v=5"><link rel="stylesheet" href="/assets/auth.css?v=5"><link rel="stylesheet" href="/assets/portal.css?v=2">
</head>
<body>
<?php if ($user): ?>
<div class="app-shell">
  <aside class="sidebar">
    <a class="brand" href="/dashboard"><span class="brand-mark">S</span><span>SWM<span class="brand-light">Portal</span><small>OPERATIONS & COMPLIANCE</small></span></a>
    <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="primary-navigation"><span>☰</span> Menu</button>
    <div class="sidebar-navigation" id="primary-navigation">
    <div class="nav-caption">WORKSPACE</div>
    <nav><a class="nav-item <?= $currentPath === '/dashboard' || $currentPath === '/' ? 'active' : '' ?>" href="/dashboard"><span class="nav-symbol">⌂</span>Overview</a></nav>
    <?php if ($user['role'] === 'admin'): ?>
      <div class="nav-caption nav-caption-lower">ADMINISTRATION</div>
      <nav>
        <a class="nav-item <?= str_starts_with($currentPath, '/admin/clients') ? 'active' : '' ?>" href="/admin/clients"><span class="nav-symbol">♧</span>Client directory</a>
        <a class="nav-item <?= $currentPath === '/admin' ? 'active' : '' ?>" href="/admin"><span class="nav-symbol">✓</span>Access requests</a>
      </nav>
    <?php endif; ?>
    </div>
    <div class="sidebar-bottom">
      <div class="secure-note"><span>●</span><div><strong>Organization portal</strong><small>Authorized account</small></div></div>
      <div class="user-mini"><div class="avatar"><?= App\View::e(strtoupper(substr($user['name'],0,1))) ?></div><div class="user-copy"><strong><?= App\View::e($user['name']) ?></strong><small><?= App\View::e(ucwords(str_replace('_',' ',$user['role']))) ?></small></div><form method="post" action="/logout"><input type="hidden" name="_csrf" value="<?= App\View::e(App\Csrf::token()) ?>"><button class="icon-button" aria-label="Sign out" title="Sign out">↗</button></form></div>
    </div>
  </aside>
  <main class="main-area">
    <header class="topbar"><div><div class="eyebrow">SOLID WASTE MANAGEMENT</div><div class="page-title"><?= App\View::e($title ?? 'Portal') ?></div></div><div class="topbar-right"><span class="date-label"><?= App\View::e(date('D, d M Y')) ?></span><div class="topbar-avatar"><?= App\View::e(strtoupper(substr($user['name'],0,1))) ?></div></div></header>
    <section class="content">
      <?php foreach ($flashes as $flash): ?><div class="flash flash-<?= App\View::e($flash['type']) ?>" role="status"><span><?= $flash['type'] === 'success' ? '✓' : '!' ?></span><?= App\View::e($flash['message']) ?><button onclick="this.parentElement.remove()" aria-label="Dismiss">×</button></div><?php endforeach; ?>
      <?php require $file; ?>
    </section>
    <footer class="footer"><span>SWM PORTAL</span><span>Organization workspace</span></footer>
  </main>
</div>
<?php else: ?>
  <?php foreach ($flashes as $flash): ?><div class="login-flash flash-<?= App\View::e($flash['type']) ?>" role="status"><?= App\View::e($flash['message']) ?></div><?php endforeach; ?>
  <?php require $file; ?>
<?php endif; ?>
<script src="/assets/app.js?v=2" defer></script>
</body>
</html>
