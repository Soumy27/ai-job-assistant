// Load shared config (API_BASE, WEB_BASE) into the service worker global scope.
importScripts('config.js');

chrome.runtime.onInstalled.addListener(() => {
  console.log('AI Job Assistant Extension Installed');
  chrome.alarms.create('checkDeadlines', { periodInMinutes: 60 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'checkDeadlines') {
    chrome.storage.local.get(['userid'], (result) => {
      if (result.userid) {
        chrome.notifications.create('deadline-notif-' + Date.now(), {
          type: 'basic',
          iconUrl: 'icons/icon48.png',
          title: 'Upcoming Deadline!',
          message: 'Check your dashboard for application deadlines.',
        });
      }
    });
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'PING') {
    sendResponse({ status: 'OK' });

  } else if (request.action === 'FORM_DETECTED') {
    // Show badge when a form is detected on the page
    chrome.action.setBadgeText({ text: String(request.fieldCount), tabId: sender.tab?.id });
    chrome.action.setBadgeBackgroundColor({ color: request.isJobPage ? '#1d5fbf' : '#141414', tabId: sender.tab?.id });

  } else if (request.action === 'FORM_CLEARED') {
    // Clear badge when no form is present
    if (sender.tab?.id) chrome.action.setBadgeText({ text: '', tabId: sender.tab.id });

  } else if (request.action === 'GENERATE_ANSWER') {
    // Failures come back as { error }, never as an "answer": an error string
    // returned as the answer used to be pasted straight into the form.
    chrome.storage.local.get(['token'], (result) => {
      if (!result.token) {
        sendResponse({ error: 'Sign in from the CareerAI toolbar button first.' });
        return;
      }
      fetch(`${API_BASE}/api/ai/generate-answer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${result.token}`,
        },
        // No placeholders: the server writes "Not specified" for anything
        // missing, rather than telling the model every job is at "Company".
        body: JSON.stringify({
          question: request.question,
          jobTitle: request.jobTitle || undefined,
          company: request.company || undefined,
        }),
      })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (res.status === 401) return sendResponse({ error: 'Your CareerAI session expired. Sign in again.' });
          if (!res.ok || !data.answer) return sendResponse({ error: 'Could not draft an answer. Try again.' });
          sendResponse({ answer: data.answer });
        })
        .catch(() => sendResponse({ error: 'Could not reach CareerAI. Try again.' }));
    });
    return true; // async response
  }
});

// Clear badge when tab is updated/navigated
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    chrome.action.setBadgeText({ text: '', tabId });
  }
});
