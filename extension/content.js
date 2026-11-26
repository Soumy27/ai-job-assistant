// Origin of the React dashboard, from shared config. Compared exactly: a
// substring test on the URL let any page with the dashboard's host somewhere
// in its query string pose as the dashboard and ask for the user's token.
const WEB_ORIGIN = new URL(typeof WEB_BASE !== 'undefined' ? WEB_BASE : 'http://localhost:5173').origin;
const ON_DASHBOARD = window.location.origin === WEB_ORIGIN;

// ══════════════════════════════════════════════════
// ── SECTION 1: Sync Bridge (dashboard page only) ──
// ══════════════════════════════════════════════════
if (ON_DASHBOARD) {

  window.addEventListener('message', (event) => {
    // Only the dashboard's own window, never an iframe or another origin.
    if (event.source !== window || event.origin !== WEB_ORIGIN) return;
    if (event.data?.type === 'LOGIN' && event.data.token) {
      chrome.storage.local.set({ token: event.data.token, userid: event.data.userid });
    } else if (event.data?.type === 'LOGOUT') {
      chrome.storage.local.remove(['token', 'userid']);
    } else if (event.data?.type === 'REQUEST_SYNC') {
      pushSyncToPage();
    }
  });

  function pushSyncToPage() {
    chrome.storage.local.get(['token', 'userid'], (result) => {
      window.postMessage({ type: 'EXTENSION_SYNC', token: result.token || null, userid: result.userid || null }, WEB_ORIGIN);
    });
  }

  pushSyncToPage();
  setTimeout(pushSyncToPage, 500);
  setTimeout(pushSyncToPage, 1500);
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.token || changes.userid) pushSyncToPage();
  });
}

// ══════════════════════════════════════════════════════
// ── SECTION 2: Form Detection, Autofill & AI Engine ──
// ══════════════════════════════════════════════════════

if (!ON_DASHBOARD) {

  const STYLE_ID = 'jobai-styles';
  let formDetected = false;
  let dismissed = false;   // per-page: set when the user closes the bar
  let barDisabled = false; // global: persistent off-switch from the popup toggle
  let floatingBar = null;
  let lastMatchData = null;

  // Load the persistent on/off setting, and react live when it's toggled in the popup.
  chrome.storage.local.get(['autofillBarDisabled'], (r) => {
    barDisabled = !!r.autofillBarDisabled;
    if (barDisabled) { removeFloatingBar(); formDetected = false; }
  });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.autofillBarDisabled) {
      barDisabled = !!changes.autofillBarDisabled.newValue;
      if (barDisabled) { removeFloatingBar(); formDetected = false; }
      else { dismissed = false; detectForms(); }   // re-enable: allow it to show again
    }
  });

  // ── Styles ──
  // Only the field highlights live in the page's own stylesheet. Everything we
  // draw (bar, save prompt, answer buttons) sits in a shadow root, so a site's
  // `button { … }` rules can't restyle it and ours can't leak into the site.
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .jobai-filled { outline: 2px solid #1d5fbf !important; outline-offset: 1px !important; }
      .jobai-unfilled { outline: 2px dashed #92400e !important; outline-offset: 1px !important; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // Same palette as the web app: ink, greys, one blue, one red.
  const UI_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    .card {
      position: fixed; right: 16px; z-index: 2147483647;
      width: min(380px, calc(100vw - 32px)); padding: 12px;
      background: #ffffff; color: #0a0a0a;
      border: 1px solid #e6e6e6; border-radius: 8px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06);
      transition: opacity 200ms cubic-bezier(0.23,1,0.32,1), transform 200ms cubic-bezier(0.23,1,0.32,1);
      @starting-style { opacity: 0; transform: translateY(8px); }
    }
    .bar { bottom: 16px; display: flex; align-items: center; gap: 12px; }
    .prompt { bottom: 84px; }
    .mark { flex: none; width: 28px; height: 28px; display: block; }
    .text { flex: 1; min-width: 0; }
    .title { font-size: 13px; line-height: 18px; font-weight: 600; }
    .status { font-size: 12px; line-height: 16px; color: #6b6b6b; font-variant-numeric: tabular-nums;
              white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .status.bad { color: #c4242a; }
    .note { margin-top: 4px; font-size: 12px; line-height: 16px; color: #6b6b6b; }
    .value { margin-top: 8px; padding: 6px 8px; border-radius: 6px; background: #f4f4f4;
             font-size: 12px; line-height: 16px; overflow-wrap: anywhere; }
    .row { display: flex; gap: 8px; margin-top: 12px; }
    .row .btn { flex: 1; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px;
           height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: 6px;
           font-size: 13px; font-weight: 500; line-height: 1; cursor: pointer; white-space: nowrap;
           transition: background-color 120ms ease, transform 120ms ease; }
    .btn:active:not(:disabled) { transform: scale(0.97); }
    .btn:disabled { opacity: 0.5; cursor: default; }
    .primary { background: #141414; color: #ffffff; }
    .primary:hover:not(:disabled) { background: #000000; }
    .quiet { background: #ffffff; color: #0a0a0a; border-color: #e6e6e6; }
    .quiet:hover:not(:disabled) { background: #eeeeee; }
    .icon { width: 32px; padding: 0; background: transparent; color: #6b6b6b; }
    .icon:hover { background: #eeeeee; color: #0a0a0a; }
    .assist { display: flex; gap: 6px; margin-top: 6px; }
    :focus-visible { outline: 2px solid #1d5fbf; outline-offset: 2px; }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
  `;

  const MARK_SVG = '<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7.5" fill="#141414"/><rect x="5.5" y="17" width="5" height="7" rx="2.5" fill="#f8f8f8"/><rect x="13.5" y="12.5" width="5" height="11.5" rx="2.5" fill="#f8f8f8"/><rect x="21.5" y="8" width="5" height="16" rx="2.5" fill="#1d5fbf"/></svg>';
  const CLOSE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12"/><path d="m18 6-12 12"/></svg>';

  // A host element with its own shadow root and our stylesheet inside it.
  function makeHost(id) {
    const host = document.createElement('div');
    if (id) host.id = id;
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = UI_CSS;
    root.appendChild(style);
    return { host, root };
  }

  // Small element builder. Text always goes through textContent, never
  // innerHTML: labels and values come from the page and the user.
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c) node.appendChild(c);
    return node;
  }

  // ── Form Scanning ──
  function scanForms() {
    const inputs = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]), select, textarea');
    return Array.from(inputs)
      .filter(el => el.offsetParent !== null)
      .map(input => ({
        name: input.name,
        id: input.id,
        type: input.type,
        placeholder: input.placeholder,
        label: findLabel(input),
        tagName: input.tagName.toLowerCase(),
      }));
  }

  function findLabel(input) {
    if (input.id) {
      const label = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
      if (label) return label.textContent.trim();
    }
    const parentLabel = input.closest('label');
    if (parentLabel) return parentLabel.textContent.replace(input.value, '').trim();
    if (input.getAttribute('aria-label')) return input.getAttribute('aria-label');
    return '';
  }

  // ── Autofill with visual feedback ──
  const UNFILLABLE = new Set(['hidden', 'file', 'checkbox', 'radio', 'submit', 'button', 'image', 'reset']);

  // Sites built with React (Lever, Ashby, many Workday pages) track input
  // values themselves; a plain `el.value = x` is overwritten on the next
  // render. Writing through the prototype's native setter, then firing input
  // and change, is what React listens for.
  function setFieldValue(input, value) {
    let v = String(value);
    if (input.tagName === 'SELECT') {
      const want = v.trim().toLowerCase();
      const opt = Array.from(input.options).find(
        (o) => o.value.toLowerCase() === want || o.text.trim().toLowerCase() === want
      );
      if (!opt) return false;
      v = opt.value;
    }
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype
      : input.tagName === 'SELECT' ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function flash(input, cls) {
    input.classList.add(cls);
    setTimeout(() => input.classList.remove(cls), 5000);
  }

  function autofillForms(data) {
    injectStyles();
    let filled = 0;
    document.querySelectorAll('input, select, textarea').forEach((input) => {
      if (input.tagName === 'INPUT' && UNFILLABLE.has(input.type)) return;
      const key = input.name || input.id;
      if (!key) return;
      if (data[key] && setFieldValue(input, data[key])) {
        input.classList.remove('jobai-unfilled');
        flash(input, 'jobai-filled');
        filled++;
      } else if (!input.value) {
        flash(input, 'jobai-unfilled');
      }
    });
    return filled;
  }

  // ── Job site detection ──
  function isJobApplicationPage() {
    const url = window.location.href.toLowerCase();
    const jobSites = ['greenhouse.io', 'lever.co', 'workday.com', 'icims.com', 'ashbyhq.com',
      'smartrecruiters.com', 'myworkdayjobs.com', 'jobs.lever.co', 'boards.greenhouse.io',
      'linkedin.com/jobs', 'indeed.com', 'angel.co', 'wellfound.com', 'career', 'apply', 'application'];
    if (jobSites.some(site => url.includes(site))) return true;
    const text = document.title.toLowerCase() + ' ' + (document.querySelector('h1')?.textContent?.toLowerCase() || '');
    return ['apply', 'application', 'job', 'career', 'position', 'resume', 'cover letter'].some(kw => text.includes(kw));
  }

  // ── Floating Action Bar ──
  function detectForms() {
    const fields = scanForms();
    const hasForm = fields.length >= 3;
    const isJobPage = isJobApplicationPage();

    if (hasForm && !formDetected && !dismissed && !barDisabled) {
      formDetected = true;
      injectStyles();
      showFloatingBar(fields.length, isJobPage);
      chrome.runtime.sendMessage({ action: 'FORM_DETECTED', fieldCount: fields.length, isJobPage });
    } else if (!hasForm && formDetected) {
      formDetected = false;
      removeFloatingBar();
      chrome.runtime.sendMessage({ action: 'FORM_CLEARED' });
    }
  }

  function showFloatingBar(fieldCount, isJobPage) {
    if (floatingBar) return;
    const { host, root } = makeHost('jobai-floating-bar');
    floatingBar = host;

    const mark = el('span');
    mark.innerHTML = MARK_SVG; // static markup, no page data
    const close = el('button', { class: 'btn icon', type: 'button', 'aria-label': 'Close CareerAI bar' });
    close.innerHTML = CLOSE_SVG;
    const fill = el('button', { class: 'btn primary', type: 'button', id: 'jobai-autofill-btn', text: 'Autofill' });

    root.appendChild(el('div', { class: 'card bar', role: 'region', 'aria-label': 'CareerAI' }, [
      mark.firstChild,
      el('div', { class: 'text' }, [
        el('div', { class: 'title', text: isJobPage ? 'Application form' : 'Form on this page' }),
        el('div', { class: 'status', id: 'jobai-status-text', 'aria-live': 'polite',
                    text: `${fieldCount} field${fieldCount === 1 ? '' : 's'} found` }),
      ]),
      fill,
      close,
    ]));
    document.body.appendChild(host);

    fill.addEventListener('click', triggerAutofill);
    close.addEventListener('click', () => {
      removeFloatingBar();
      formDetected = false;
      dismissed = true;   // don't let the MutationObserver bring it back on this page
      chrome.runtime.sendMessage({ action: 'FORM_CLEARED' });
    });
  }

  function removeFloatingBar() {
    if (floatingBar) { floatingBar.remove(); floatingBar = null; }
  }

  function barParts() {
    const root = floatingBar?.shadowRoot;
    return {
      btn: root?.getElementById('jobai-autofill-btn'),
      status: root?.getElementById('jobai-status-text'),
    };
  }

  const AUTOFILL_ERRORS = {
    'signed-out': 'Sign in from the CareerAI toolbar button first.',
    network: 'Could not reach CareerAI. Try again.',
  };

  // The one autofill path, used by the bar and by the toolbar popup alike.
  // Resolves to { filled, total } or { error }.
  function runAutofill() {
    return new Promise((resolve) => {
      const fieldDetails = scanForms();
      const fields = fieldDetails.map((f) => f.name || f.id).filter(Boolean);

      chrome.storage.local.get(['token', 'customFields'], (result) => {
        if (!result.token) return resolve({ error: 'signed-out' });
        fetch(`${API_BASE}/api/ai/match-fields`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${result.token}` },
          body: JSON.stringify({ fields, fieldDetails }),
        })
          .then(async (res) => {
            if (res.status === 401) return resolve({ error: 'signed-out' });
            if (!res.ok) throw new Error(String(res.status));
            const data = await res.json();
            lastMatchData = data;

            // Adaptive learning payoff: values the user saved on earlier
            // applications fill only what the server left empty.
            const merged = { ...data.matchedData };
            for (const [key, value] of Object.entries(result.customFields || {})) {
              if (!merged[key]) merged[key] = value;
            }

            const filled = autofillForms(merged);
            setTimeout(startAdaptiveLearning, 2000);
            resolve({ filled, total: data.stats?.total ?? fields.length });
          })
          .catch(() => resolve({ error: 'network' }));
      });
    });
  }

  async function triggerAutofill() {
    const { btn, status } = barParts();
    if (btn) { btn.disabled = true; btn.textContent = 'Filling…'; }
    const result = await runAutofill();
    const now = barParts();
    if (now.btn) { now.btn.disabled = false; now.btn.textContent = 'Autofill'; }
    if (now.status) {
      now.status.classList.toggle('bad', Boolean(result.error));
      now.status.textContent = result.error
        ? AUTOFILL_ERRORS[result.error]
        : `${result.filled} of ${result.total} filled. Dashed ones need you.`;
    }
    return result;
  }

  // ── Adaptive learning ──
  // When the user types into a field we could not fill, offer to remember it.
  function startAdaptiveLearning() {
    const inputs = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea');

    inputs.forEach(input => {
      if (input.dataset.jobaiTracked) return;
      input.dataset.jobaiTracked = 'true';

      input.addEventListener('blur', () => {
        const key = input.name || input.id;
        if (!key || !input.value.trim()) return;

        // Only for fields the backend couldn't match and we haven't learned yet.
        if (lastMatchData?.matchedData && !lastMatchData.matchedData[key]) {
          chrome.storage.local.get(['customFields'], ({ customFields }) => {
            if (customFields && customFields[key]) return;
            showSavePrompt(key, input.value.trim(), findLabel(input));
          });
        }
      });
    });
  }

  function showSavePrompt(fieldKey, value, label) {
    if (document.getElementById('jobai-save-prompt')) return;

    const { host, root } = makeHost('jobai-save-prompt');
    const shown = value.length > 80 ? `${value.slice(0, 80)}…` : value;
    const yes = el('button', { class: 'btn primary', type: 'button', text: 'Remember' });
    const no = el('button', { class: 'btn quiet', type: 'button', text: 'Not now' });
    const card = el('div', { class: 'card prompt', role: 'dialog', 'aria-label': 'Remember this answer' }, [
      el('div', { class: 'title', text: `Remember "${label || fieldKey}"?` }),
      el('div', { class: 'value', text: shown }),
      el('p', { class: 'note', text: 'Saved in this browser and used the next time a form asks for it.' }),
      el('div', { class: 'row' }, [yes, no]),
    ]);
    root.appendChild(card);
    document.body.appendChild(host);

    yes.addEventListener('click', () => {
      chrome.storage.local.get(['customFields'], (result) => {
        const customFields = result.customFields || {};
        customFields[fieldKey] = value;
        chrome.storage.local.set({ customFields }, () => {
          card.replaceChildren(el('div', { class: 'title', role: 'status', text: 'Saved for next time.' }));
          setTimeout(() => host.remove(), 1500);
        });
      });
    });
    no.addEventListener('click', () => host.remove());
    setTimeout(() => host.remove(), 15000);
  }

  // Best guess at what the job is, from the page itself. Job boards put the
  // role in the h1 and the employer in og:site_name; either may be missing.
  function pageContext() {
    const heading = document.querySelector('h1')?.textContent?.trim() || '';
    const site = document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')?.trim() || '';
    return { jobTitle: heading.slice(0, 120), company: site.slice(0, 80) };
  }

  // ── AI answer drafting ──
  // A small "Draft answer" control under each long-answer box.
  function injectAIAssistants() {
    document.querySelectorAll('textarea').forEach(textarea => {
      if (textarea.dataset.jobaiAssisted) return;
      textarea.dataset.jobaiAssisted = 'true';

      const questionText = findLabel(textarea) || textarea.placeholder || textarea.previousElementSibling?.textContent?.trim() || '';
      if (!questionText) return;

      const { host, root } = makeHost();
      host.style.display = 'block';
      const btn = el('button', { class: 'btn quiet', type: 'button', text: 'Draft answer' });
      const note = el('span', { class: 'status', 'aria-live': 'polite' });
      note.style.alignSelf = 'center';
      root.appendChild(el('div', { class: 'assist' }, [btn, note]));

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        btn.disabled = true;
        btn.textContent = 'Drafting…';
        note.textContent = '';
        note.classList.remove('bad');

        chrome.runtime.sendMessage({ action: 'GENERATE_ANSWER', question: questionText, ...pageContext() }, (response) => {
          btn.disabled = false;
          if (response?.answer) {
            setFieldValue(textarea, response.answer);
            injectStyles();
            textarea.classList.remove('jobai-unfilled');
            flash(textarea, 'jobai-filled');
            btn.textContent = 'Draft again';
            note.textContent = 'Read it before you submit.';
          } else {
            btn.textContent = 'Draft answer';
            note.classList.add('bad');
            note.textContent = response?.error || 'Could not draft an answer.';
          }
        });
      });

      textarea.parentNode.insertBefore(host, textarea.nextSibling);
    });
  }

  // ── Message listener for popup ──
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'RUN_AUTOFILL') {
      triggerAutofill().then(sendResponse);
    } else if (request.action === 'SCAN_FORMS') {
      sendResponse({ fields: scanForms() });
    } else if (request.action === 'AUTOFILL') {
      const filled = autofillForms(request.data);
      sendResponse({ status: 'success', filled });
    }
    return true;
  });

  // ── Init ──
  window.addEventListener('load', () => {
    setTimeout(() => {
      detectForms();
      injectAIAssistants();
    }, 1500);
  });

  // Watch for dynamic content — debounced so we run AT MOST once per 300ms of
  // quiet, instead of on every single DOM mutation (which lags busy SPAs).
  let mutationTimer = null;
  const observer = new MutationObserver(() => {
    if (mutationTimer) clearTimeout(mutationTimer);
    mutationTimer = setTimeout(() => {
      detectForms();
      injectAIAssistants();
    }, 300);
  });
  observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
}
