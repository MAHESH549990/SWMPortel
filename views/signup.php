<div class="login-page signup-page">
  <section class="login-aside">
    <a class="brand brand-login" href="/login"><span class="brand-mark">S</span><span>SWM<span class="brand-light">Portal</span><small>COMPLIANCE & OPERATIONS</small></span></a>
    <div class="login-message">
      <div class="tiny-label"><i></i> ORGANIZATION WORKSPACE</div>
      <h1>Join your<br>organization’s <span>workspace.</span></h1>
      <p>Request access to the tools your organization uses to manage waste operations and compliance records.</p>
      <div class="login-feature-list"><div><b>01</b><span><strong>One organization workspace</strong><small>Keep day-to-day records in one place</small></span></div><div><b>02</b><span><strong>Account access is reviewed</strong><small>An administrator approves each request</small></span></div></div>
    </div>
    <div class="aside-foot">SOLID WASTE MANAGEMENT <span>·</span> SECURE PORTAL</div>
  </section>
  <main class="login-main"><div class="login-card signup-card">
    <div class="mobile-brand"><span class="brand-mark">S</span> SWM Portal</div>
    <div class="login-heading-icon">＋</div><div class="eyebrow">NEW ORGANIZATION ACCOUNT</div>
    <h2>Request access</h2><p class="login-subtitle">Create your account request. Your administrator will review it before access is enabled.</p>
    <form method="post" action="/signup" class="login-form">
      <input type="hidden" name="_csrf" value="<?= App\View::e(App\Csrf::token()) ?>">
      <label for="name">Full name</label><div class="input-wrap"><span>◉</span><input id="name" name="name" type="text" autocomplete="name" placeholder="Your name" required maxlength="120"></div>
      <label for="email">Work email</label><div class="input-wrap"><span>✉</span><input id="email" name="email" type="email" autocomplete="email" placeholder="name@organization.in" required maxlength="190"></div>
      <label for="password">Create password</label><div class="input-wrap"><span>⌑</span><input id="password" name="password" type="password" autocomplete="new-password" placeholder="At least 12 characters" required minlength="12" maxlength="4096"><button type="button" class="show-password" data-password-toggle="password">Show</button></div><div class="password-strength"><span id="password-strength-label">Use at least 12 characters</span><div class="strength-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></div></div>
      <label for="password_confirmation">Confirm password</label><div class="input-wrap"><span>⌑</span><input id="password_confirmation" name="password_confirmation" type="password" autocomplete="new-password" placeholder="Enter it again" required minlength="12" maxlength="4096"><button type="button" class="show-password" data-password-toggle="password_confirmation">Show</button></div><div class="password-match" id="password-match" aria-live="polite"></div>
      <button class="primary-button" type="submit">Submit access request <span>→</span></button>
    </form>
    <div class="login-security"><span>◈</span><div><strong>Approval required</strong><small>You cannot sign in until your administrator approves this request.</small></div></div>
    <div class="login-help">Already have access? <a href="/login">Sign in</a></div>
  </div><div class="login-copyright">© <?= date('Y') ?> SWM Portal <span>·</span> Authorized organization use</div></main>
</div>
