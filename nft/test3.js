// test3.js - Web server with a real call to gcp.list_existing_audits()
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const Busboy = require('busboy');

const PORT = process.env.PORT || 7002;

// In GCP this file lives next to call_gcp.py and gcs.py in /home/jupyter/test1.
const CALL_GCP_SCRIPT = path.join(__dirname, 'call_gcp.py');
const PYTHON_BIN = process.env.PYTHON_BIN || 'python3';

function callGcp(funcName, args = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      PYTHON_BIN,
      [CALL_GCP_SCRIPT, funcName, JSON.stringify(args)],
      { timeout: 30000, cwd: __dirname },
      (err, stdout, stderr) => {
        if (err) {
          return reject(new Error(stderr || err.message));
        }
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

const server = http.createServer(async (req, res) => {
  const url = req.url;

  console.log(`[${new Date().toISOString()}] Request: ${url}`);

  // ── API route: save an uploaded file to /tmp ─────────────────────────────
  if (url === '/api/upload-temp' && req.method === 'POST') {
    const busboy = Busboy({ headers: req.headers });
    let savedPath = null;
    let originalName = null;
    let uploadError = null;

    busboy.on('file', (fieldname, fileStream, info) => {
      originalName = info.filename;
      // Prefix with timestamp so concurrent/duplicate filenames never collide.
      const safeName = `${Date.now()}_${originalName}`;
      savedPath = path.join(os.tmpdir(), safeName);
      const writeStream = fs.createWriteStream(savedPath);
      fileStream.pipe(writeStream);
      fileStream.on('error', (err) => { uploadError = err; });
      writeStream.on('error', (err) => { uploadError = err; });
    });

    busboy.on('finish', () => {
      if (uploadError || !savedPath) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: uploadError ? uploadError.message : 'no file received' }));
        return;
      }
      console.log(`📥 Saved upload: ${originalName} -> ${savedPath}`);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ savedPath, originalName }));
    });

    req.pipe(busboy);
    return;
  }

  // ── API route: real call to gcp.upload_temp_to_bucket() ─────────────────
  if (url === '/api/send-to-bucket' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const { tempPath, originalName, folderName } = JSON.parse(body);
        if (!tempPath || !originalName || !folderName) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'tempPath, originalName, and folderName are all required' }));
          return;
        }
        const uris = await callGcp('upload_temp_to_bucket', {
          temp_path: tempPath,
          original_name: originalName,
          folder_name: folderName,
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ uris }));
      } catch (err) {
        console.error('upload_temp_to_bucket failed:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // ── API route: real call to gcp.list_existing_audits() ──────────────────
  if (url === '/api/list-audits' && req.method === 'POST') {
    try {
      const audits = await callGcp('list_existing_audits', {});
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ audits }));
    } catch (err) {
      console.error('list_existing_audits failed:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (url === '/' || url === '/hello') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`
      <!DOCTYPE html>
      <html lang="he">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Audit Assistant</title>
        <style>
          body {
            font-family: system-ui, Arial, sans-serif;
            text-align: center;
            padding: 40px 20px;
            background: #0f2a24;
            color: #fff;
            margin: 0;
            min-height: 100vh;
          }
          h1 { font-size: 2.5rem; margin: 0 0 10px 0; }
          p { font-size: 1.1rem; opacity: 0.9; margin-bottom: 20px; }

          .btn {
            background: #00b4d8;
            color: #fff;
            border: none;
            padding: 12px 24px;
            font-size: 1rem;
            font-weight: bold;
            border-radius: 5px;
            cursor: pointer;
            transition: background 0.2s ease;
            box-shadow: 0 4px 6px rgba(0,0,0,0.1);
            margin: 5px;
          }
          .btn:hover { background: #0096c7; }
          .port { margin-top: 40px; font-size: 1rem; opacity: 0.7; }

          /* ── List Audits panel ────────────────────────────────────── */
          .audits-panel {
            max-width: 600px;
            margin: 30px auto;
            background: rgba(0, 0, 0, 0.4);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 8px;
            padding: 20px;
            text-align: center;
          }
          .audits-panel h3 { margin: 0 0 12px 0; font-size: 1.2rem; }
          #auditsOutput {
            width: 100%;
            min-height: 100px;
            margin-top: 15px;
            padding: 12px;
            font-family: 'Courier New', Courier, monospace;
            font-size: 0.9rem;
            border-radius: 5px;
            border: 1px solid rgba(255,255,255,0.2);
            background: rgba(255,255,255,0.06);
            color: #a9fef7;
            text-align: left;
            white-space: pre-wrap;
            word-wrap: break-word;
            box-sizing: border-box;
          }

          /* ── Upload File panel ────────────────────────────────────── */
          .upload-panel {
            max-width: 600px;
            margin: 30px auto;
            background: rgba(0, 0, 0, 0.4);
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 8px;
            padding: 20px;
            text-align: center;
          }
          .upload-panel h3 { margin: 0 0 12px 0; font-size: 1.2rem; }
          .upload-panel label {
            display: block;
            font-size: 0.85rem;
            opacity: 0.8;
            margin-bottom: 4px;
            text-align: left;
          }
          #folderNameInput {
            width: 100%;
            padding: 8px 10px;
            font-size: 0.95rem;
            border-radius: 5px;
            border: 1px solid rgba(255,255,255,0.2);
            background: rgba(255,255,255,0.08);
            color: #a9fef7;
            box-sizing: border-box;
            margin-bottom: 14px;
          }
          #uploadOutput {
            width: 100%;
            min-height: 60px;
            margin-top: 15px;
            padding: 12px;
            font-family: 'Courier New', Courier, monospace;
            font-size: 0.9rem;
            border-radius: 5px;
            border: 1px solid rgba(255,255,255,0.2);
            background: rgba(255,255,255,0.06);
            color: #a9fef7;
            text-align: left;
            white-space: pre-wrap;
            word-wrap: break-word;
            box-sizing: border-box;
          }
          #bucketOutput {
            width: 100%;
            min-height: 60px;
            margin-top: 15px;
            padding: 12px;
            font-family: 'Courier New', Courier, monospace;
            font-size: 0.9rem;
            border-radius: 5px;
            border: 1px solid rgba(255,255,255,0.2);
            background: rgba(255,255,255,0.06);
            color: #a9fef7;
            text-align: left;
            white-space: pre-wrap;
            word-wrap: break-word;
            box-sizing: border-box;
          }
        </style>
      </head>
      <body>
        <h1>מציג קוד עוזר ביקורת 💻</h1>
        <p>Audit Assistant</p>

        <!-- ── List Existing Audits (real gcp.list_existing_audits) ─────── -->
        <div class="audits-panel">
          <h3>📂 List Existing Audits</h3>
          <button class="btn" onclick="listAudits()">Refresh Audit List</button>
          <div id="auditsOutput">Click the button to load audits from the bucket…</div>
        </div>

        <!-- ── Upload File (saves to /tmp on the server; folder name is
             captured separately for use in a later "send to bucket" step) ── -->
        <div class="upload-panel">
          <h3>📤 Upload File</h3>
          <label for="folderNameInput">Folder name (used later when sending to the bucket):</label>
          <input type="text" id="folderNameInput" placeholder="e.g. bakara_test1" oninput="updateFolderName()">
          <input type="file" id="fileInput" style="color:#fff">
          <br><br>
          <button class="btn" onclick="uploadFile()">Upload to /tmp</button>
          <div id="uploadOutput">No file uploaded yet.</div>
          <br>
          <button class="btn" onclick="sendToBucket()" id="sendToBucketBtn" disabled>Send to Bucket</button>
          <div id="bucketOutput">Upload a file first.</div>
        </div>

        <p class="port">Running on port: <strong>${PORT}</strong></p>
        <p><small>${new Date().toLocaleString('he-IL')}</small></p>

        <script>
          // Holds whatever the user typed in the folder-name field. This is
          // NOT yet used to build a GCS path — it's just captured here for
          // the next step (a future "send to bucket" call that will build
          // something like {folderName}/{originalName}).
          let currentFolderName = '';
          function updateFolderName() {
            currentFolderName = document.getElementById('folderNameInput').value.trim();
          }

          function getApiUrl(routeName) {
            let basePath = window.location.pathname;
            if (basePath.charAt(basePath.length - 1) === '/') {
              basePath = basePath.slice(0, -1);
            }
            return basePath + '/' + routeName;
          }

          // Calls the real gcp.list_existing_audits() via the Node backend,
          // which spawns call_gcp.py -> imports gcs.py -> runs it.
          async function listAudits() {
            const outEl = document.getElementById('auditsOutput');
            outEl.textContent = 'Loading…';
            try {
              const apiUrl = getApiUrl('api/list-audits');
              const res = await fetch(apiUrl, { method: 'POST' });
              const data = await res.json();
              if (data.error) {
                outEl.textContent = 'Error: ' + data.error;
                return;
              }
              const audits = data.audits || [];
              outEl.textContent = audits.length
                ? audits.join('\\n')
                : '(no audits found in bucket)';
            } catch (err) {
              outEl.textContent = 'Request failed: ' + err.message;
            }
          }

          // Holds the result of the most recent /tmp upload, so the
          // "Send to Bucket" button has something to act on.
          let lastUpload = null; // { savedPath, originalName }

          async function uploadFile() {
            const outEl = document.getElementById('uploadOutput');
            const fileInput = document.getElementById('fileInput');
            const file = fileInput.files[0];
            if (!file) {
              outEl.textContent = 'Pick a file first.';
              return;
            }
            outEl.textContent = 'Uploading…';
            try {
              const formData = new FormData();
              formData.append('file', file);
              const apiUrl = getApiUrl('api/upload-temp');
              const res = await fetch(apiUrl, { method: 'POST', body: formData });
              const data = await res.json();
              if (data.error) {
                outEl.textContent = 'Error: ' + data.error;
                return;
              }
              lastUpload = { savedPath: data.savedPath, originalName: data.originalName };
              document.getElementById('sendToBucketBtn').disabled = false;
              document.getElementById('bucketOutput').textContent = 'Ready to send.';
              outEl.textContent =
                'Saved to: ' + data.savedPath + '\\n' +
                'Original name: ' + data.originalName + '\\n' +
                'Folder name (captured, not yet used): ' + (currentFolderName || '(none entered)');
            } catch (err) {
              outEl.textContent = 'Request failed: ' + err.message;
            }
          }

          async function sendToBucket() {
            const outEl = document.getElementById('bucketOutput');
            if (!lastUpload) {
              outEl.textContent = 'Upload a file first.';
              return;
            }
            if (!currentFolderName) {
              outEl.textContent = 'Enter a folder name first.';
              return;
            }
            outEl.textContent = 'Sending to bucket…';
            try {
              const apiUrl = getApiUrl('api/send-to-bucket');
              const res = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  tempPath: lastUpload.savedPath,
                  originalName: lastUpload.originalName,
                  folderName: currentFolderName,
                }),
              });
              const data = await res.json();
              if (data.error) {
                outEl.textContent = 'Error: ' + data.error;
                return;
              }
              outEl.textContent = 'Uploaded to:\\n' + (data.uris || []).join('\\n');
            } catch (err) {
              outEl.textContent = 'Request failed: ' + err.message;
            }
          }
        </script>
      </body>
      </html>
    `);
  }
  else if (url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
  }
  else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server running on http://0.0.0.0:${PORT}`);
});