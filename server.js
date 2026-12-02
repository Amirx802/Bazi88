// سرور بازی گردی - بدون هیچ پکیج اضافه (Node.js 18 به بالا)
// اجرا:  ADMIN_PASS="رمز-جدید" node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const PASS = process.env.ADMIN_PASS;
if (!PASS) { console.error('ADMIN_PASS را تنظیم کن'); process.exit(1); }
const DATA = path.join(__dirname, 'data'), FILES = path.join(DATA, 'files'), DB = path.join(DATA, 'games.json');
fs.mkdirSync(FILES, {recursive:true});
let games = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : [];
const save = () => fs.writeFileSync(DB, JSON.stringify(games));
const MAX = 80 * 1024 * 1024;

const send = (res, code, obj) => { res.writeHead(code, {'Content-Type':'application/json'}); res.end(JSON.stringify(obj)); };
const isAdmin = req => {
  const h = s => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(h(decodeURIComponent(req.headers['x-pass'] || '')), h(PASS));
};
const body = req => new Promise((ok, no) => {
  let size = 0; const parts = [];
  req.on('data', c => { size += c.length; if (size > MAX) { no(new Error('big')); req.destroy(); } else parts.push(c); });
  req.on('end', () => ok(Buffer.concat(parts)));
  req.on('error', no);
});
const store = b64 => { const id = crypto.randomUUID(); fs.writeFileSync(path.join(FILES, id), Buffer.from(b64, 'base64')); return id; };

http.createServer(async (req, res) => {
  try {
    const p = new URL(req.url, 'http://x').pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'GET' && p === '/') {
      res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
    }
    if (req.method === 'GET' && p === '/api/games') {
      const admin = isAdmin(req);
      return send(res, 200, games.filter(g => g.approved || admin));
    }
    if (p === '/api/login') return send(res, isAdmin(req) ? 200 : 401, {});
    let m;
    if (req.method === 'GET' && (m = p.match(/^\/files\/([0-9a-f-]{36})$/))) {
      const g = games.find(g => g.file === m[1] || g.shots.includes(m[1]));
      if (!g) return send(res, 404, {});
      if (!g.approved && !isAdmin(req)) return send(res, 401, {});
      res.writeHead(200, {'Content-Type':'application/octet-stream', 'Content-Disposition':'attachment'});
      return fs.createReadStream(path.join(FILES, m[1])).pipe(res);
    }
    if (req.method === 'POST' && p === '/api/games') {
      const d = JSON.parse(await body(req));
      const name = String(d.name || '').trim().slice(0, 40);
      if (!name || !['html','apk'].includes(d.type) || typeof d.file !== 'string' ||
          !Array.isArray(d.shots) || d.shots.length < 6 || d.shots.length > 19) return send(res, 400, {});
      games.push({id: Date.now(), name, type: d.type, approved: false, installs: 0, comments: [],
        category: ['اکشن','ماشینی','معمایی','ماجراجویی','سایر'].includes(d.category) ? d.category : 'سایر',
        author: String(d.author || '').trim().slice(0, 30) || 'ناشناس',
        avatar: /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]{1,100000}$/.test(d.avatar) ? d.avatar : '',
        file: store(d.file), shots: d.shots.map(store)});
      save(); return send(res, 201, {});
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/games\/(\d+)\/install$/))) {
      const g = games.find(g => g.id === Number(m[1]) && g.approved);
      if (!g) return send(res, 404, {});
      g.installs = (g.installs || 0) + 1; save(); return send(res, 200, {});
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/games\/(\d+)\/comment$/))) {
      const g = games.find(g => g.id === Number(m[1]) && g.approved);
      const d = JSON.parse(await body(req)), stars = Number(d.stars), text = String(d.text || '').trim().slice(0, 300);
      if (!g || ![1,2,3,4,5].includes(stars)) return send(res, 400, {});
      g.comments = [...(g.comments || []), {id: crypto.randomUUID(), name: String(d.name || '').trim().slice(0, 30) || 'ناشناس', stars, text}].slice(-200);
      save(); return send(res, 201, {});
    }
    if (req.method === 'DELETE' && (m = p.match(/^\/api\/games\/(\d+)\/comment\/([0-9a-f-]{36})$/))) {
      if (!isAdmin(req)) return send(res, 401, {});
      const g = games.find(g => g.id === Number(m[1]));
      if (!g) return send(res, 404, {});
      g.comments = (g.comments || []).filter(c => c.id !== m[2]); save(); return send(res, 200, {});
    }
    if ((m = p.match(/^\/api\/games\/(\d+)$/)) && ['PUT','DELETE'].includes(req.method)) {
      if (!isAdmin(req)) return send(res, 401, {});
      const g = games.find(g => g.id === Number(m[1]));
      if (!g) return send(res, 404, {});
      if (req.method === 'PUT') g.approved = true;
      else {
        games = games.filter(x => x !== g);
        [g.file, ...g.shots].forEach(f => fs.rmSync(path.join(FILES, f), {force:true}));
      }
      save(); return send(res, 200, {});
    }
    send(res, 404, {});
  } catch { if (!res.headersSent) send(res, 400, {}); }
}).listen(PORT, () => console.log('http://localhost:' + PORT));
