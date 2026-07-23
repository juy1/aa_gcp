// Per-tab browser session + in-progress audit identity.
//
// Identity is sent explicitly on every request — NOT cookies (the GCP
// Workbench proxy strips Set-Cookie headers).
//
// sessionStorage (not localStorage) is used deliberately so each browser
// tab gets its own sessionId / auditPrefix and thus its own tmp/{sessionId}/
// folder. localStorage is shared across tabs and would collapse parallel
// runs into one folder (and let "ביקורת חדשה" in one tab wipe the other).
//
// Trade-off: closing a tab drops these keys in the browser; server files
// under tmp/ remain until the idle sweep. Draft restore only works while
// the same tab is still open (or the keys are still in that tab's sessionStorage).

var SESSION_ID_KEY = 'sessionId';
var AUDIT_PREFIX_KEY = 'auditPrefix';

function getOrCreateBrowserSessionId() {
  var id = sessionStorage.getItem(SESSION_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem(SESSION_ID_KEY, id);
  }
  // Drop legacy shared key so old localStorage ids cannot leak across tabs.
  try { localStorage.removeItem(SESSION_ID_KEY); } catch (e) { /* ignore */ }
  return id;
}

function getAuditPrefix() {
  return sessionStorage.getItem(AUDIT_PREFIX_KEY) || null;
}

function setAuditPrefix(prefix) {
  if (!prefix) return;
  sessionStorage.setItem(AUDIT_PREFIX_KEY, String(prefix));
  try { localStorage.removeItem(AUDIT_PREFIX_KEY); } catch (e) { /* ignore */ }
}

function clearAuditPrefix() {
  sessionStorage.removeItem(AUDIT_PREFIX_KEY);
  try { localStorage.removeItem(AUDIT_PREFIX_KEY); } catch (e) { /* ignore */ }
}
