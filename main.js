const { app, BrowserWindow, shell, dialog } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const FIXED_PORT = 18472;
const RENDERER_DIR = path.join(__dirname, 'renderer');
const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const APP_VERSION = PKG.version || '8.7.8';
const GITHUB_REPO = 'dsgsdfhsdf/stadium-aerial-intro';
const FM_CLUBS = JSON.parse(fs.readFileSync(path.join(__dirname, 'fm-clubs.json'), 'utf8'));

function compareSemver(a, b) {
  const pa = String(a).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function checkGithubUpdate() {
  try {
    const resp = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: {
        'User-Agent': `stadium-aerial-intro/${APP_VERSION}`,
        'Accept': 'application/vnd.github+json',
      },
    });
    if (!resp.ok) {
      return { currentVersion: APP_VERSION, hasUpdate: false };
    }
    const rel = await resp.json();
    const latestVersion = String(rel.tag_name || '').replace(/^v/i, '');
    const hasUpdate = Boolean(latestVersion && compareSemver(latestVersion, APP_VERSION) > 0);
    const exeAsset = Array.isArray(rel.assets)
      ? rel.assets.find((a) => /\.exe$/i.test(a.name || ''))
      : null;
    return {
      currentVersion: APP_VERSION,
      latestVersion: latestVersion || APP_VERSION,
      hasUpdate,
      releaseName: rel.name || rel.tag_name || '',
      releaseNotes: rel.body || '새로운 업데이트가 출시되었습니다.',
      downloadUrl: (exeAsset && exeAsset.browser_download_url) || rel.html_url || `https://github.com/${GITHUB_REPO}/releases`,
      releaseUrl: rel.html_url || `https://github.com/${GITHUB_REPO}/releases`,
    };
  } catch (_) {
    return { currentVersion: APP_VERSION, hasUpdate: false };
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

let server = null;
let mainWindow = null;
let fmLogosDir = null;

function detectFmLogosDir() {
  const home = os.homedir();
  const roots = [
    path.join(home, 'Documents', 'Sports Interactive'),
    path.join(home, 'OneDrive', '문서', 'Sports Interactive'),
    path.join(home, 'OneDrive', 'Documents', 'Sports Interactive'),
  ];

  const found = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    try {
      const entries = fs.readdirSync(root, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (!/^Football Manager/i.test(entry.name)) continue;
        const logosPath = path.join(root, entry.name, 'graphics', 'logos');
        if (fs.existsSync(logosPath)) {
          const verMatch = entry.name.match(/(\d+)/);
          const ver = verMatch ? parseInt(verMatch[1], 10) : 0;
          const normalizedVer = ver < 100 ? 2000 + ver : ver;
          found.push({ path: logosPath, name: entry.name, ver: normalizedVer });
        }
      }
    } catch (_) {}
  }

  found.sort((a, b) => b.ver - a.ver);
  return found.length > 0 ? found[0].path : null;
}

function findLogoFilesForId(baseDir, id) {
  if (!baseDir || !fs.existsSync(baseDir)) return [];
  const idStr = String(id);
  const results = [];

  const variants = [
    { relDir: path.join('Clubs', 'Normal', 'Normal'), label: '기본', exact: `${idStr}.png` },
    { relDir: path.join('Clubs', 'Alternatives', 'Normal'), label: '대체', prefix: `${idStr}alt` },
    { relDir: path.join('Clubs', 'Retro', 'Normal'), label: '레트로', prefix: `${idStr}` },
    { relDir: path.join('Clubs', 'Fantasy', 'Normal'), label: '판타지', prefix: `${idStr}` },
    { relDir: path.join('Clubs', 'Normal', 'Small'), label: '소형', exact: `${idStr}.png` },
  ];

  for (const v of variants) {
    const dir = path.join(baseDir, v.relDir);
    if (!fs.existsSync(dir)) continue;

    if (v.exact) {
      const fp = path.join(dir, v.exact);
      if (fs.existsSync(fp)) {
        results.push({
          variant: v.label,
          relPath: path.join(v.relDir, v.exact),
        });
      }
    } else if (v.prefix) {
      // Check common exact names first to avoid scanning 70k files
      const candidates = [
        `${idStr}.png`,
        `${idStr}alt.png`,
        `${idStr}alt1.png`,
        `${idStr}alt2.png`,
        `${idStr}retro.png`,
      ];
      for (const name of candidates) {
        const fp = path.join(dir, name);
        if (fs.existsSync(fp)) {
          results.push({
            variant: v.label,
            relPath: path.join(v.relDir, name),
          });
        }
      }
    }
  }

  // Fallback: check directly under baseDir/<id>.png
  if (results.length === 0) {
    const direct = path.join(baseDir, `${idStr}.png`);
    if (fs.existsSync(direct)) {
      results.push({ variant: '기본', relPath: `${idStr}.png` });
    }
  }

  return results;
}

function searchFmLogos(query) {
  const q = (query || '').trim().toLowerCase();
  if (!q || !fmLogosDir) return [];

  const matches = [];
  const seenKey = new Set();

  // 1. Direct numeric FM ID search
  if (/^\d+$/.test(q)) {
    const numId = parseInt(q, 10);
    const known = FM_CLUBS.find((c) => c.id === numId);
    const files = findLogoFilesForId(fmLogosDir, numId);
    for (const f of files) {
      const key = `${numId}:${f.relPath}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      matches.push({
        id: numId,
        nameKo: known ? known.ko.split(' ')[0] : `FM ID ${numId}`,
        nameEn: known ? known.en : `Club #${numId}`,
        league: known ? known.league : 'FM Direct ID',
        variant: f.variant,
        imageUrl: `/api/fm-logos/image?path=${encodeURIComponent(f.relPath)}`,
      });
    }
  }

  // 2. Search built-in Korean + English club dictionary
  const qTokens = q.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const club of FM_CLUBS) {
    const hay = `${club.ko} ${club.en} ${club.league} ${club.id}`.toLowerCase();
    if (qTokens.every((t) => hay.includes(t))) {
      let score = 0;
      if (club.ko.toLowerCase().startsWith(q) || club.en.toLowerCase().startsWith(q)) score += 10;
      if (club.ko.toLowerCase().split(' ').includes(q) || club.en.toLowerCase() === q) score += 20;
      scored.push({ club, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  for (const { club } of scored.slice(0, 20)) {
    const files = findLogoFilesForId(fmLogosDir, club.id);
    // Prioritize Normal, then Alternatives/Retro (limit to 3 variants per club)
    for (const f of files.slice(0, 3)) {
      const key = `${club.id}:${f.relPath}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      matches.push({
        id: club.id,
        nameKo: club.ko.split(' ')[0],
        nameEn: club.en,
        league: club.league,
        variant: f.variant,
        imageUrl: `/api/fm-logos/image?path=${encodeURIComponent(f.relPath)}`,
      });
    }
  }

  return matches.slice(0, 30);
}

function sendJson(res, statusCode, obj) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(JSON.stringify(obj));
}

function startLocalServer(port = FIXED_PORT) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer(async (req, res) => {
      const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const urlPath = parsedUrl.pathname;

      // GitHub Release Auto-Update API
      if (urlPath === '/api/update/check') {
        const info = await checkGithubUpdate();
        return sendJson(res, 200, info);
      }

      if (urlPath === '/api/update/open') {
        const target = parsedUrl.searchParams.get('url') || `https://github.com/${GITHUB_REPO}/releases/latest`;
        if (/^https:\/\/github\.com\//i.test(target) || /^https:\/\/objects\.githubusercontent\.com\//i.test(target)) {
          shell.openExternal(target);
        }
        return sendJson(res, 200, { ok: true });
      }

      // FM Logos API endpoints
      if (urlPath === '/api/fm-logos/status') {
        if (!fmLogosDir) fmLogosDir = detectFmLogosDir();
        const folderLabel = fmLogosDir
          ? path.basename(path.dirname(path.dirname(fmLogosDir)))
          : null;
        return sendJson(res, 200, {
          found: Boolean(fmLogosDir),
          baseDir: fmLogosDir,
          label: folderLabel,
        });
      }

      if (urlPath === '/api/fm-logos/pick-folder') {
        if (!mainWindow) return sendJson(res, 200, { canceled: true });
        const result = await dialog.showOpenDialog(mainWindow, {
          title: 'FM 로고패치 폴더 선택 (graphics/logos)',
          properties: ['openDirectory'],
          defaultPath: fmLogosDir || path.join(os.homedir(), 'Documents'),
        });
        if (!result.canceled && result.filePaths[0]) {
          fmLogosDir = result.filePaths[0];
          return sendJson(res, 200, {
            canceled: false,
            found: true,
            baseDir: fmLogosDir,
            label: path.basename(fmLogosDir),
          });
        }
        return sendJson(res, 200, { canceled: true });
      }

      if (urlPath === '/api/fm-logos/search') {
        if (!fmLogosDir) fmLogosDir = detectFmLogosDir();
        const q = parsedUrl.searchParams.get('q') || '';
        const items = searchFmLogos(q);
        return sendJson(res, 200, { found: Boolean(fmLogosDir), items });
      }

      if (urlPath === '/api/fm-logos/image') {
        if (!fmLogosDir) {
          res.writeHead(404);
          res.end('FM logos directory not configured');
          return;
        }
        const rel = parsedUrl.searchParams.get('path') || '';
        const full = path.resolve(fmLogosDir, rel);
        if (!full.startsWith(path.resolve(fmLogosDir))) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        fs.readFile(full, (err, data) => {
          if (err) {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=3600',
          });
          res.end(data);
        });
        return;
      }

      // Static renderer files
      const safeRel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fullPath = path.resolve(RENDERER_DIR, safeRel);

      if (!fullPath.startsWith(path.resolve(RENDERER_DIR))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      fs.readFile(fullPath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
    });

    srv.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && port === FIXED_PORT) {
        startLocalServer(0).then(resolve).catch(reject);
      } else {
        reject(err);
      }
    });

    srv.listen(port, '127.0.0.1', () => {
      const addr = srv.address();
      server = srv;
      resolve(addr.port);
    });
  });
}

async function createWindow() {
  fmLogosDir = detectFmLogosDir();
  const port = await startLocalServer(FIXED_PORT);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#020409',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    title: '홈구장 항공뷰 인트로 생성기 v8.7.8',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (server) {
    server.close();
    server = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
