const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const initSqlJs = require('sql.js');

const app = express();
const PORT = 3000;

// --------------- Database setup ---------------
let db;

function saveDB() {
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync('data.db', buffer);
}

async function initDB() {
  const SQL = await initSqlJs();

  if (fs.existsSync('data.db')) {
    const buffer = fs.readFileSync('data.db');
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  // Create tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('photographer','viewer')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      photographer_id INTEGER NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  saveDB();

  // Seed test accounts
  const seedUsers = [
    { username: 'photo_studio', email: 'photo@example.com', password: '123456', role: 'photographer' },
    { username: 'art_lover', email: 'art@example.com', password: '123456', role: 'viewer' }
  ];

  for (const u of seedUsers) {
    const stmt = db.prepare('SELECT id FROM users WHERE username = ?');
    stmt.bind([u.username]);
    const exists = stmt.step();
    stmt.free();

    if (!exists) {
      const hash = bcrypt.hashSync(u.password, 10);
      db.run('INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [u.username, u.email, hash, u.role]);
      console.log(`Seeded user: ${u.username} (${u.role})`);
    }
  }
  saveDB();
}

// --------------- Middleware ---------------
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: 'photoshare-secret-key-2026',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, maxAge: 24 * 60 * 60 * 1000 }
}));

// Flash message middleware
app.use((req, res, next) => {
  res.locals.message = req.session.message || null;
  delete req.session.message;
  res.locals.user = req.session.user || null;
  next();
});

// --------------- Multer setup ---------------
const storage = multer.diskStorage({
  destination: path.join(__dirname, 'uploads'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const name = Date.now() + '-' + Math.random().toString(36).substring(2, 8) + ext;
    cb(null, name);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only image files (jpg, png, gif, webp) are allowed'));
    }
  }
});

// --------------- Auth middleware ---------------
function requireAuth(req, res, next) {
  if (!req.session.user) {
    req.session.message = { type: 'warning', text: '请先登录' };
    return res.redirect('/login');
  }
  next();
}

function requirePhotographer(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'photographer') {
    return res.status(403).send('只有摄影师可以访问此页面');
  }
  next();
}

function requirePhotoOwner(req, res, next) {
  const stmt = db.prepare('SELECT * FROM photos WHERE id = ?');
  stmt.bind([req.params.id]);
  let photo = null;
  if (stmt.step()) photo = stmt.getAsObject();
  stmt.free();

  if (!photo) return res.status(404).send('照片不存在');
  if (photo.photographer_id !== req.session.user.id) {
    return res.status(403).send('您只能管理自己的照片');
  }
  res.locals.photo = photo;
  next();
}

// --------------- Home route ---------------
app.get('/', (req, res) => {
  const search = req.query.search || '';
  const sort = req.query.sort || 'newest';
  const order = sort === 'oldest' ? 'ASC' : 'DESC';

  let sql;
  let params;
  if (search) {
    sql = `SELECT photos.*, users.username FROM photos JOIN users ON photos.photographer_id = users.id WHERE photos.title LIKE ? ORDER BY photos.uploaded_at ${order}`;
    params = ['%' + search + '%'];
  } else {
    sql = `SELECT photos.*, users.username FROM photos JOIN users ON photos.photographer_id = users.id ORDER BY photos.uploaded_at ${order}`;
    params = [];
  }

  const stmt = db.prepare(sql);
  stmt.bind(params);
  const photos = [];
  while (stmt.step()) photos.push(stmt.getAsObject());
  stmt.free();

  res.render('home', { photos, search, sort: sort || 'newest' });
});

// --------------- Photo detail route ---------------
app.get('/photo/:id', (req, res) => {
  const stmt = db.prepare(`SELECT photos.*, users.username FROM photos JOIN users ON photos.photographer_id = users.id WHERE photos.id = ?`);
  stmt.bind([req.params.id]);
  let photo = null;
  if (stmt.step()) photo = stmt.getAsObject();
  stmt.free();

  if (!photo) return res.status(404).send('照片不存在');
  res.render('detail', { photo });
});

// --------------- Download route ---------------
app.get('/download/:id', requireAuth, (req, res) => {
  const stmt = db.prepare('SELECT * FROM photos WHERE id = ?');
  stmt.bind([req.params.id]);
  let photo = null;
  if (stmt.step()) photo = stmt.getAsObject();
  stmt.free();

  if (!photo) return res.status(404).send('照片不存在');

  const filePath = path.join(__dirname, 'uploads', photo.filename);
  if (!fs.existsSync(filePath)) return res.status(404).send('文件不存在');

  res.download(filePath, photo.original_name);
});

// --------------- Upload routes ---------------
app.get('/upload', requireAuth, requirePhotographer, (req, res) => {
  res.render('upload');
});

app.post('/upload', requireAuth, requirePhotographer, (req, res) => {
  upload.array('photos', 10)(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_COUNT') {
        req.session.message = { type: 'error', text: '单次最多上传 10 张照片' };
      } else {
        req.session.message = { type: 'error', text: err.message || '上传失败' };
      }
      return res.redirect('/upload');
    }
    if (!req.files || req.files.length === 0) {
      req.session.message = { type: 'error', text: '请选择照片文件' };
      return res.redirect('/upload');
    }

    const { title, description } = req.body;
    const insertStmt = db.prepare(
      'INSERT INTO photos (photographer_id, title, description, filename, original_name, mime_type) VALUES (?, ?, ?, ?, ?, ?)'
    );

    for (const file of req.files) {
      insertStmt.bind([
        req.session.user.id,
        title || file.originalname,
        description || '',
        file.filename,
        file.originalname,
        file.mimetype
      ]);
      insertStmt.step();
      insertStmt.reset();
    }
    insertStmt.free();
    saveDB();

    const count = req.files.length;
    req.session.message = { type: 'success', text: `成功上传 ${count} 张照片！` };
    res.redirect('/my-photos');
  });
});

// --------------- My Photos routes ---------------
app.get('/my-photos', requireAuth, requirePhotographer, (req, res) => {
  const stmt = db.prepare('SELECT * FROM photos WHERE photographer_id = ? ORDER BY uploaded_at DESC');
  stmt.bind([req.session.user.id]);
  const photos = [];
  while (stmt.step()) photos.push(stmt.getAsObject());
  stmt.free();

  res.render('my-photos', { photos });
});

app.post('/edit-photo/:id', requireAuth, requirePhotoOwner, (req, res) => {
  const { title, description } = req.body;
  db.run('UPDATE photos SET title = ?, description = ? WHERE id = ?', [title, description || '', req.params.id]);
  saveDB();
  req.session.message = { type: 'success', text: '照片信息已更新' };
  res.redirect('/my-photos');
});

app.post('/delete-photo/:id', requireAuth, requirePhotoOwner, (req, res) => {
  const photo = res.locals.photo;
  const filePath = path.join(__dirname, 'uploads', photo.filename);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  db.run('DELETE FROM photos WHERE id = ?', [req.params.id]);
  saveDB();
  req.session.message = { type: 'success', text: '照片已删除' };
  res.redirect('/my-photos');
});

// --------------- Profile route ---------------
app.get('/profile', requireAuth, (req, res) => {
  const stmt = db.prepare('SELECT * FROM users WHERE id = ?');
  stmt.bind([req.session.user.id]);
  let profile = null;
  if (stmt.step()) profile = stmt.getAsObject();
  stmt.free();

  let photoCount = 0;
  if (profile.role === 'photographer') {
    const countStmt = db.prepare('SELECT COUNT(*) AS count FROM photos WHERE photographer_id = ?');
    countStmt.bind([profile.id]);
    if (countStmt.step()) photoCount = countStmt.getAsObject().count;
    countStmt.free();
  }
  res.render('profile', { profile, photoCount });
});

// --------------- Auth routes ---------------
app.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('login');
});

app.post('/login', (req, res) => {
  const { username, password } = req.body;
  const stmt = db.prepare('SELECT * FROM users WHERE username = ?');
  stmt.bind([username]);
  let user = null;
  if (stmt.step()) user = stmt.getAsObject();
  stmt.free();

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    req.session.message = { type: 'error', text: '用户名或密码错误' };
    return res.redirect('/login');
  }
  req.session.user = { id: user.id, username: user.username, email: user.email, role: user.role };
  req.session.message = { type: 'success', text: `欢迎回来，${user.username}！` };
  res.redirect('/');
});

app.get('/register', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('register');
});

app.post('/register', (req, res) => {
  const { username, email, password, role } = req.body;
  if (!['photographer', 'viewer'].includes(role)) {
    req.session.message = { type: 'error', text: '无效的角色选择' };
    return res.redirect('/register');
  }
  try {
    const hash = bcrypt.hashSync(password, 10);
    db.run('INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)', [username, email, hash, role]);
    saveDB();
    req.session.message = { type: 'success', text: '注册成功！请登录。' };
    res.redirect('/login');
  } catch (err) {
    if (err.message && err.message.includes('UNIQUE')) {
      req.session.message = { type: 'error', text: '用户名或邮箱已被注册' };
    } else {
      req.session.message = { type: 'error', text: '注册失败，请重试' };
    }
    res.redirect('/register');
  }
});

app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/');
  });
});

// --------------- Start server ---------------
async function start() {
  await initDB();
  app.listen(PORT, () => {
    console.log(`PhotoShare running at http://localhost:${PORT}`);
  });
}

start().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
