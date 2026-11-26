document.addEventListener('DOMContentLoaded', () => {
  const $ = (id) => document.getElementById(id);
  const authSection = $('auth-section');
  const dashboardSection = $('dashboard-section');

  $('dashboard-link').href = WEB_BASE;

  function show(signedIn) {
    authSection.hidden = signedIn;
    dashboardSection.hidden = !signedIn;
  }

  function setMessage(node, text, tone) {
    node.textContent = text;
    node.className = `message${tone ? ` ${tone}` : ''}`;
    node.hidden = !text;
  }

  // ── Persistent "autofill bar on forms" switch ──
  const barToggle = $('bar-toggle');
  chrome.storage.local.get(['autofillBarDisabled'], ({ autofillBarDisabled }) => {
    barToggle.checked = !autofillBarDisabled;
  });
  barToggle.addEventListener('change', () => {
    // content.js listens for this change and shows/hides the bar live
    chrome.storage.local.set({ autofillBarDisabled: !barToggle.checked });
  });

  // ── Who is signed in ──
  function loadAccount(token) {
    fetch(`${API_BASE}/api/profile`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (res.status === 401) {
          // The stored session expired: back to sign-in, not a broken panel.
          chrome.storage.local.remove(['token', 'userid']);
          show(false);
          return null;
        }
        return res.json();
      })
      .then((data) => {
        const p = data?.personalInfo;
        if (!p) return;
        const name = [p.firstName, p.lastName].filter(Boolean).join(' ');
        if (name) $('user-name').textContent = name;
        $('user-email').textContent = p.email || '';
        $('user-avatar').textContent = ((p.firstName?.[0] || '') + (p.lastName?.[0] || '')).toUpperCase();
      })
      .catch(() => { $('user-email').textContent = 'Could not reach CareerAI.'; });
  }

  chrome.storage.local.get(['token'], ({ token }) => {
    show(Boolean(token));
    if (token) loadAccount(token);
  });

  // ── Sign in / create account ──
  const authForm = $('auth-form');
  const authSubmit = $('auth-submit');
  const authMessage = $('auth-message');
  let isSignup = false;

  function setMode(signup) {
    isSignup = signup;
    $('name-row').hidden = !signup;
    $('auth-name').required = signup;
    $('auth-title').textContent = signup ? 'Create your account' : 'Sign in';
    authSubmit.textContent = signup ? 'Create account' : 'Sign in';
    $('auth-toggle-text').textContent = signup ? 'Already have an account?' : 'No account yet?';
    $('auth-toggle-btn').textContent = signup ? 'Sign in' : 'Create one';
    $('auth-password').autocomplete = signup ? 'new-password' : 'current-password';
  }

  $('auth-toggle-btn').addEventListener('click', () => {
    setMode(!isSignup);
    setMessage(authMessage, '');
  });

  authForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;
    const name = $('auth-name').value.trim() || undefined;
    if (!email || !password || (isSignup && !name)) {
      setMessage(authMessage, 'Fill in every field.', 'bad');
      return;
    }

    authSubmit.disabled = true;
    authSubmit.textContent = isSignup ? 'Creating…' : 'Signing in…';
    setMessage(authMessage, '');

    fetch(`${API_BASE}${isSignup ? '/api/auth/register' : '/api/auth/login'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) throw new Error(data.error || 'Something went wrong.');

        if (isSignup) {
          setMode(false);
          $('auth-password').value = '';
          setMessage(authMessage, 'Account created. Sign in to continue.', 'good');
          return;
        }
        chrome.storage.local.set({ token: data.token, userid: data.userid }, () => {
          show(true);
          loadAccount(data.token);
        });
      })
      .catch((err) => {
        setMessage(
          authMessage,
          err.message === 'Failed to fetch' ? 'Could not reach CareerAI. Check your connection.' : err.message,
          'bad'
        );
      })
      .finally(() => {
        authSubmit.disabled = false;
        authSubmit.textContent = isSignup ? 'Create account' : 'Sign in';
      });
  });

  // ── Sign out ──
  $('ext-logout-btn').addEventListener('click', () => {
    chrome.storage.local.remove(['token', 'userid'], () => {
      $('user-name').textContent = 'Signed in';
      $('user-email').textContent = '';
      $('user-avatar').textContent = '';
      setMode(false);
      show(false);
    });
  });

  // ── Autofill this page ──
  // Runs the same code as the in-page bar (content.js runAutofill), so the
  // two can't drift apart.
  const fillBtn = $('scan-forms-btn');
  const fillResult = $('fill-result');

  fillBtn.addEventListener('click', () => {
    fillBtn.disabled = true;
    fillBtn.textContent = 'Filling…';
    setMessage(fillResult, '');

    const done = (text, tone) => {
      fillBtn.disabled = false;
      fillBtn.textContent = 'Autofill page';
      setMessage(fillResult, text, tone);
    };

    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      if (!tab || !/^https?:/.test(tab.url || '')) {
        done('Autofill works on web pages, not browser pages.', 'bad');
        return;
      }
      chrome.tabs.sendMessage(tab.id, { action: 'RUN_AUTOFILL' }, (result) => {
        if (chrome.runtime.lastError || !result) {
          done('Reload this page once, then try again.', 'bad');
        } else if (result.error === 'signed-out') {
          done('Your session expired. Sign out and sign in again.', 'bad');
        } else if (result.error) {
          done('Could not reach CareerAI. Try again.', 'bad');
        } else if (result.total === 0) {
          done('No form fields on this page.');
        } else {
          done(`Filled ${result.filled} of ${result.total} fields.`, result.filled ? 'good' : '');
        }
      });
    });
  });
});
