// serve-static.js — static file server + audit-draft persistence + file
// upload staging and bucket push (Node → call_gcp.py → gcs.py bridge).
//
// SESSION ISOLATION: each browser gets its own tmp/{sessionId}/ subfolder,
// identified by a long-lived cookie (NOT sessionStorage — sessionStorage
// dies when the tab closes, which would defeat the whole point of saving
// drafts server-side so they survive a closed tab). Folders are cleaned up
// automatically by an idle-timeout sweep, not by any "session end" event
// (there isn't one — HTTP is stateless and the server has no way to know
// when a tab closes).
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const Busboy = require('busboy');

const PORT = process.env.PORT || 7004;

// How long a session's files can sit untouched before the sweep removes
// them. 48h — generous enough that closing your laptop overnight doesn't
// lose your draft, short enough that abandoned drafts don't accumulate forever.
const IDLE_THRESHOLD_MS = 48 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000; // check hourly

// Assumes call_gcp.py/gcs.py sit next to this file, and
// upload_temp_to_bucket() already exists in gcs.py.
const CALL_GCP_SCRIPT = path.join(__dirname, 'call_gcp.py');
const PYTHON_BIN = process.env.PYTHON_BIN || 'python3';

function callGcp(funcName, args = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      PYTHON_BIN,
      [CALL_GCP_SCRIPT, funcName, JSON.stringify(args)],
      { timeout: 60000, cwd: __dirname },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        try {
          const parsed = JSON.parse(stdout.trim());
          if (parsed.error) return reject(new Error(parsed.error));
          resolve(parsed.result);
        } catch (parseErr) {
          reject(new Error(`Failed to parse Python output: ${stdout}`));
        }
      }
    );
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg':  'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf':  'font/ttf',
};

// Base tmp/ folder — session subfolders live inside this, e.g.
// tmp/8f3a2b1c-.../Audit_ביקורת_רכבים_X7Z64_metadata.json
const BASE_TMP_DIR = path.join(__dirname, 'tmp');
if (!fs.existsSync(BASE_TMP_DIR)) {
  fs.mkdirSync(BASE_TMP_DIR, { recursive: true });
}

// Seed / mock product files for the outputs page (not session-scoped).
const TMP_INPUT_DIR = path.join(__dirname, 'tmp_input');
if (!fs.existsSync(TMP_INPUT_DIR)) {
  fs.mkdirSync(TMP_INPUT_DIR, { recursive: true });
}

// ── Session identification (explicit, via request payload/query —
// NOT cookies. The Workbench proxy appears to strip Set-Cookie headers,
// confirmed by every request getting a fresh session id despite the
// cookie logic being correct — so client-generated + explicitly-passed
// IDs are used instead, same pattern already proven reliable for auditPrefix.)
function sessionDir(sessionId) {
  const safe = String(sessionId).replace(/[^a-zA-Z0-9-]/g, '');
  const dir = path.join(BASE_TMP_DIR, safe || 'unknown-session');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

// ── Audit folder/file naming ─────────────────────────────────────────────
// "Audit_{שם הביקורת}_{5-char id}" — Hebrew is kept fully intact (GCS
// object names are UTF-8 native), only characters that would break a path
// get stripped. Generated once (on the first draft save) and used as the
// identifier for everything from that point — local filenames included,
// not just the eventual bucket path.
function generateShortId(len = 5) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I — avoids visual ambiguity
  let id = '';
  for (let i = 0; i < len; i++) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return id;
}

function sanitizeForPath(str) {
  return String(str || 'ביקורת')
    .trim()
    .replace(/[\/\\#\[\]\*\?:<>|"']/g, '')
    .replace(/\s+/g, '_');
}

// Safe local disk filename: keep Hebrew/letters, strip path + Windows-illegal
// chars. originalName for GCS stays separate (caller keeps info.filename).
function sanitizeFilenameForLocalDisk(filename) {
  const base = path.basename(String(filename || 'file'));
  const ext = path.extname(base);
  let name = path.basename(base, ext)
    .replace(/[\/\\#\[\]\*\?:<>|"']/g, '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/\.+$/g, '')
    .trim();
  if (!name) name = 'file';
  if (name.length > 120) name = name.slice(0, 120);
  return name + ext;
}

function generateAuditPrefix(name) {
  return `Audit_${sanitizeForPath(name)}_${generateShortId()}`;
}

function draftFilePath(dir, auditPrefix) {
  const safe = sanitizeForPath(auditPrefix);
  return path.join(dir, `${safe}_metadata.json`);
}

/** Same canonical key as upload.html — used for cross-panel tmp dedupe. */
function normalizeFileName(name) {
  return String(name || '')
    .trim()
    .replace(/\s*\(\d+\)(?=\.[^.]+$)/, '')
    .toLowerCase();
}

/**
 * Document files staged under tmp/{session}/ for an audit.
 * Disk name: {prefix}_{category}_{timestamp}_{safeOriginal}
 */
function listStagedDocuments(dir, auditPrefix) {
  const prefixPart = sanitizeForPath(auditPrefix);
  const re = new RegExp(
    '^' + prefixPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
    '_(plan|normative|data)_(\\d+)_(.+)$'
  );
  const files = [];
  if (!fs.existsSync(dir)) return files;
  for (const name of fs.readdirSync(dir)) {
    if (name.endsWith('_metadata.json')) continue;
    const m = name.match(re);
    if (!m) continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (!st.isFile()) continue;
    files.push({
      storedName: name,
      category: m[1],
      originalName: m[3].replace(/_/g, ' '),
      size: st.size,
    });
  }
  return files;
}

/** Files in project-root tmp_input/ — shown as current products on outputs.html. */
function listTmpInputFiles() {
  const files = [];
  if (!fs.existsSync(TMP_INPUT_DIR)) return files;
  for (const name of fs.readdirSync(TMP_INPUT_DIR)) {
    if (name.startsWith('.')) continue;
    const full = path.join(TMP_INPUT_DIR, name);
    let st;
    try {
      st = fs.statSync(full);
    } catch (_) {
      continue;
    }
    if (!st.isFile()) continue;
    files.push({
      storedName: name,
      originalName: name,
      size: st.size,
    });
  }
  files.sort((a, b) =>
    String(a.originalName).localeCompare(String(b.originalName), 'he')
  );
  return files;
}

function existingNormalizedNames(dir, auditPrefix) {
  const set = new Set();
  for (const f of listStagedDocuments(dir, auditPrefix)) {
    set.add(normalizeFileName(f.originalName));
  }
  return set;
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

// ── Idle-timeout sweep ────────────────────────────────────────────────────
// Removes session folders that have sat untouched past IDLE_THRESHOLD_MS.
// Runs once at startup and then on an interval — nothing ties this to any
// browser event, since none exist that reliably fire on tab close.
function sweepIdleSessions() {
  if (!fs.existsSync(BASE_TMP_DIR)) return;
  let removed = 0;
  const entries = fs.readdirSync(BASE_TMP_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory());

  for (const entry of entries) {
    const dirPath = path.join(BASE_TMP_DIR, entry.name);
    let files;
    try {
      files = fs.readdirSync(dirPath);
    } catch (e) {
      continue; // folder vanished mid-sweep, skip
    }

    let newestMtime = 0;
    for (const f of files) {
      try {
        const stat = fs.statSync(path.join(dirPath, f));
        newestMtime = Math.max(newestMtime, stat.mtimeMs);
      } catch (e) { /* file vanished mid-check, ignore it */ }
    }

    const isEmpty = files.length === 0;
    const isIdle = newestMtime > 0 && (Date.now() - newestMtime) > IDLE_THRESHOLD_MS;

    if (isEmpty || isIdle) {
      try {
        fs.rmSync(dirPath, { recursive: true, force: true });
        removed++;
      } catch (e) {
        console.error(`Sweep: failed to remove ${dirPath}:`, e.message);
      }
    }
  }

  if (removed > 0) {
    console.log(`🧹 Idle sweep: removed ${removed} session folder(s)`);
  }
}

sweepIdleSessions(); // once at startup, in case the server was down for a while
setInterval(sweepIdleSessions, SWEEP_INTERVAL_MS);

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  console.log(`[${new Date().toISOString()}] ${req.method} ${pathname}`);

  // ── POST /api/save-audit-draft — write the in-progress audit form ───────
  if (pathname === '/api/save-audit-draft' && req.method === 'POST') {
    try {
      const body = await readRequestBody(req);
      const payload = JSON.parse(body);
      const sid = payload.sessionId;
      if (!sid) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'sessionId is required' }));
        return;
      }
      const dir = sessionDir(sid);

      const auditPrefix = payload.auditPrefix || generateAuditPrefix(payload.name);
      payload.auditPrefix = auditPrefix;

      const filePath = draftFilePath(dir, auditPrefix);
      fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf-8');
      console.log(`📝 Saved draft: ${filePath}`);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ saved: true, auditPrefix }));
    } catch (err) {
      console.error('save-audit-draft failed:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ── DELETE /api/clear-tmp?sessionId=... — wipe THIS session's own folder ──
  if (pathname === '/api/clear-tmp' && req.method === 'DELETE') {
    const sid = parsedUrl.searchParams.get('sessionId');
    if (!sid) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'sessionId query param is required' }));
      return;
    }
    try {
      const dir = sessionDir(sid);
      const files = fs.readdirSync(dir);
      for (const f of files) {
        fs.unlinkSync(path.join(dir, f));
      }
      console.log(`🗑️  Cleared session ${sid} (${files.length} file(s) removed)`);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ cleared: files.length }));
    } catch (err) {
      console.error('clear-tmp failed:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ── DELETE /api/delete-audit-draft?auditPrefix=...&sessionId=... ────────
  if (pathname === '/api/delete-audit-draft' && req.method === 'DELETE') {
    const auditPrefix = parsedUrl.searchParams.get('auditPrefix');
    const sid = parsedUrl.searchParams.get('sessionId');
    if (!auditPrefix || !sid) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'auditPrefix and sessionId query params are required' }));
      return;
    }
    const dir = sessionDir(sid);
    fs.unlink(draftFilePath(dir, auditPrefix), (err) => {
      if (err && err.code !== 'ENOENT') {
        console.error('delete-audit-draft failed:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ deleted: true }));
    });
    return;
  }

  // ── GET /api/get-audit-draft?auditPrefix=...&sessionId=... — read it back ──
  if (pathname === '/api/get-audit-draft' && req.method === 'GET') {
    const auditPrefix = parsedUrl.searchParams.get('auditPrefix');
    const sid = parsedUrl.searchParams.get('sessionId');
    if (!auditPrefix || !sid) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'auditPrefix and sessionId query params are required' }));
      return;
    }
    const dir = sessionDir(sid);
    const filePath = draftFilePath(dir, auditPrefix);
    fs.readFile(filePath, 'utf-8', (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'draft not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(data);
    });
    return;
  }

  // ── POST /api/submit-audit-files — save to session tmp/, push to bucket ──
  if (pathname === '/api/submit-audit-files' && req.method === 'POST') {
    const busboy = Busboy({ headers: req.headers });
    const savedFiles = []; // { category, tempPath, originalName }
    const writePromises = [];
    let auditPrefix = null;
    let sid = null;
    let uploadError = null;

    // IMPORTANT: upload.html appends 'sessionId' and 'auditPrefix' BEFORE
    // any file parts, specifically so these 'field' events fire before any
    // 'file' events below — otherwise we wouldn't know which session folder
    // to stage into, or what to name each file, as it arrives.
    busboy.on('field', (fieldname, val) => {
      if (fieldname === 'auditPrefix') auditPrefix = val;
      if (fieldname === 'sessionId') sid = val;
    });

    busboy.on('file', (fieldname, fileStream, info) => {
      const category = fieldname; // 'plan' | 'normative' | 'data'
      const prefixPart = auditPrefix ? sanitizeForPath(auditPrefix) : 'UNKNOWN_PREFIX';
      const originalName = info.filename || 'file';
      const dir = sessionDir(sid || 'unknown-session');

      // Skip re-staging when the same display name already exists in tmp/
      // (any category) — avoids timestamped duplicates on upload↔processing loops.
      if (auditPrefix && sid) {
        const existing = existingNormalizedNames(dir, auditPrefix);
        if (existing.has(normalizeFileName(originalName))) {
          console.log(`⏭ Skip existing staged file: ${originalName}`);
          fileStream.resume();
          writePromises.push(Promise.resolve());
          return;
        }
      }

      const safeFile = sanitizeFilenameForLocalDisk(originalName);
      const safeName = `${prefixPart}_${category}_${Date.now()}_${safeFile}`;
      const tempPath = path.join(dir, safeName);
      const writeStream = fs.createWriteStream(tempPath);
      fileStream.pipe(writeStream);

      const writeDone = new Promise((resolve, reject) => {
        fileStream.on('error', reject);
        writeStream.on('error', reject);
        writeStream.on('finish', () => {
          // originalName keeps the real (often Hebrew) name for GCS object naming
          savedFiles.push({ category, tempPath, originalName });
          resolve();
        });
      });
      writePromises.push(writeDone);
    });

    busboy.on('finish', async () => {
      try {
        await Promise.all(writePromises);
      } catch (err) {
        uploadError = err;
      }

      if (uploadError) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: uploadError.message }));
        return;
      }
      if (!auditPrefix || !sid) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'auditPrefix and sessionId are required' }));
        return;
      }

      const dir = sessionDir(sid);
      // Nothing new to stage (all skipped as already in tmp/) — still OK to continue wizard.
      if (savedFiles.length === 0) {
        console.log(`📥 No new files to stage for ${auditPrefix} (already in tmp/ or empty submit)`);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          uploaded: [],
          skippedExisting: true,
          stagedLocally: true,
          messageHe: 'הקבצים כבר שמורים מקומית — ממשיכים לעיבוד.',
        }));
        return;
      }

      console.log(`📥 Staged ${savedFiles.length} file(s) for ${auditPrefix}, pushing to bucket...`);
      const uploadedUris = [];
      const failures = [];

      for (const f of savedFiles) {
        const folderName = `${auditPrefix}/${f.category}`;
        const prefixedName = `${auditPrefix}_${f.originalName}`;
        try {
          const uris = await callGcp('upload_temp_to_bucket', {
            temp_path: f.tempPath,
            original_name: prefixedName,
            folder_name: folderName,
          });
          uploadedUris.push(...uris);
          // Keep the local staged copy in tmp/ so upload ↔ processing
          // navigation can rehydrate the file lists. Idle sweep still
          // cleans session folders later.
        } catch (err) {
          console.error(`Bucket push failed for ${f.originalName}:`, err.message);
          failures.push({ file: f.originalName, error: err.message });
        }
      }

      // Push the draft JSON alongside the documents, at the audit's root
      // folder. Kept OUT of uploadedUris deliberately — the client-facing
      // "N files uploaded" count should reflect documents only.
      let metadataUri = null;
      const jsonPath = draftFilePath(dir, auditPrefix);
      if (fs.existsSync(jsonPath)) {
        try {
          const uris = await callGcp('upload_temp_to_bucket', {
            temp_path: jsonPath,
            original_name: `${auditPrefix}_metadata.json`,
            folder_name: auditPrefix,
          });
          metadataUri = uris[0] || null;
          // Once successfully in the bucket, the local copy is no longer
          // needed — clean it up, same as the document files above. Only
          // on success: if the push failed, keep it locally so it can be
          // retried rather than losing the only copy.
          fs.unlink(jsonPath, () => {});
        } catch (err) {
          console.error(`Bucket push failed for metadata.json:`, err.message);
          failures.push({ file: 'metadata.json', error: err.message });
        }
      }

      if (failures.length > 0 && uploadedUris.length === 0) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          error: 'all_files_failed_cloud_upload',
          messageHe: 'הקבצים נשמרו מקומית בשרת, אך ההעלאה לענן נכשלה. ניתן לנסות שוב מאוחר יותר.',
          stagedLocally: true,
          failures,
        }));
      } else if (failures.length > 0) {
        res.writeHead(207, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          uploaded: uploadedUris,
          metadataUri,
          failures,
          stagedLocally: true,
          messageHe: 'חלק מהקבצים הועלו לענן; אחרים נשמרו רק מקומית בשרת.',
        }));
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ uploaded: uploadedUris, metadataUri }));
      }
    });

    req.pipe(busboy);
    return;
  }

  // ── GET /api/list-staged-files?sessionId=&auditPrefix= ─────────────────
  // Lists document files still in this session's tmp/ for the active audit
  // (present when bucket push failed or was skipped). Used to rehydrate the
  // upload UI after returning from processing.html.
  if (pathname === '/api/list-staged-files' && req.method === 'GET') {
    try {
      const sid = parsedUrl.searchParams.get('sessionId');
      const auditPrefix = parsedUrl.searchParams.get('auditPrefix');
      if (!sid || !auditPrefix) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'sessionId and auditPrefix are required' }));
        return;
      }
      const files = listStagedDocuments(sessionDir(sid), auditPrefix);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ files }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ── GET /api/list-tmp-input — product seed files for outputs.html ───────
  if (pathname === '/api/list-tmp-input' && req.method === 'GET') {
    try {
      const files = listTmpInputFiles();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ files }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ── GET /api/tmp-input-file?file= — download a tmp_input/ file ──────────
  if (pathname === '/api/tmp-input-file' && req.method === 'GET') {
    try {
      const fileName = parsedUrl.searchParams.get('file');
      if (!fileName) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'file query param is required' }));
        return;
      }
      const base = path.basename(fileName);
      if (base !== fileName || base.includes('..')) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'invalid file name' }));
        return;
      }
      const full = path.join(TMP_INPUT_DIR, base);
      if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'file not found' }));
        return;
      }
      const data = fs.readFileSync(full);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="' + encodeURIComponent(base) + '"',
      });
      res.end(data);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ── GET|DELETE /api/staged-file?sessionId=&file= ───────────────────────
  if (pathname === '/api/staged-file' && (req.method === 'GET' || req.method === 'DELETE')) {
    try {
      const sid = parsedUrl.searchParams.get('sessionId');
      const fileName = parsedUrl.searchParams.get('file');
      if (!sid || !fileName) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'sessionId and file are required' }));
        return;
      }
      // Prevent path traversal — only a bare basename inside the session dir.
      const base = path.basename(fileName);
      if (base !== fileName || base.includes('..')) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'invalid file name' }));
        return;
      }
      const full = path.join(sessionDir(sid), base);
      if (!fs.existsSync(full)) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'file not found' }));
        return;
      }

      if (req.method === 'DELETE') {
        fs.unlinkSync(full);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      const data = fs.readFileSync(full);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="' + encodeURIComponent(base) + '"',
      });
      res.end(data);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ── Static file serving (dashboard.html, upload.html, audit-assistant.css) ──
  let filePath = pathname === '/' ? 'dashboard.html' : pathname.slice(1);
  filePath = path.join(__dirname, filePath);

  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found: ' + pathname);
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Static + draft-persistence server running on http://0.0.0.0:${PORT}`);
  console.log(`   Session-scoped tmp/ folders, idle sweep every ${SWEEP_INTERVAL_MS / 60000}min (threshold ${IDLE_THRESHOLD_MS / 3600000}h)`);
});
