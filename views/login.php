<div class="login-page">
  <section class="login-aside">
    <a class="brand brand-login" href="/login"><span class="brand-mark">S</span><span>SWM<span class="brand-light">Portal</span><small>COMPLIANCE & OPERATIONS</small></span></a>
    <div class="login-message">
      <div class="tiny-label"><i></i> ORGANIZATION WORKSPACE</div>
      <h1>Waste operations,<br><span>managed in one place.</span></h1>
      <p>A shared workspace for organization accounts, collection records, and compliance activity.</p>
      <div class="login-feature-list">
        <div><b>01</b><span><strong>Connected operations</strong><small>Clients, pickups and facilities in one workspace</small></span></div>
        <div><b>02</b><span><strong>Traceable evidence</strong><small>Records that support accountable decisions</small></span></div>
        <div><b>03</b><span><strong>Protected access</strong><small>Role-based access for your organization</small></span></div>
      </div>
    </div>
    <div class="aside-foot">SOLID WASTE MANAGEMENT <span>·</span> SECURE PORTAL</div>
    <div class="aside-orbit orbit-one"></div><div class="aside-orbit orbit-two"></div>
  </section>
  <main class="login-main">
    <div class="login-card">
      <div class="mobile-brand"><span class="brand-mark">S</span> SWM Portal</div>
      <div class="login-heading-icon">↗</div>
      <div class="eyebrow">ORGANIZATION SIGN IN</div>
      <h2>Welcome back</h2>
      <p class="login-subtitle">Sign in with the account provided by your administrator.</p>
      <form method="post" action="/login" class="login-form">
        <input type="hidden" name="_csrf" value="<?= App\View::e(App\Csrf::token()) ?>">
        <label for="email">Work email</label>
        <div class="input-wrap"><span>✉</span><input id="email" name="email" type="email" autocomplete="username" placeholder="name@organization.in" required maxlength="190" autofocus></div>
        <div class="password-label"><label for="password">Password</label></div>
        <div class="input-wrap"><span>⌑</span><input id="password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required maxlength="4096"><button type="button" class="show-password" data-password-toggle="password">Show</button></div>
        <button class="primary-button" type="submit">Sign in <span>→</span></button>
      </form>
      <div class="login-security"><span>◈</span><div><strong>Private organization workspace</strong><small>Your account activity is protected by secure access controls.</small></div></div>
      <div class="login-help">Need an account? <a href="/signup">Request access</a></div>
    </div>
    <div class="login-copyright">© <?= date('Y') ?> SWM Portal <span>·</span> Authorized organization use</div>
  </main>
</div>
