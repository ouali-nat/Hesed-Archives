#!/usr/bin/env python3
"""Hesed local preview: Python static server + local Supabase config injection."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import json
import os
from urllib.parse import urlsplit, unquote, quote, parse_qs
from datetime import datetime, timezone
import mimetypes
import re
import uuid

ROOT = Path(__file__).resolve().parents[1]
ENV_FILE = ROOT / '.env.local'

def read_env(path):
    values = {}
    for raw in path.read_text(encoding='utf-8').splitlines():
        line = raw.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, value = line.split('=', 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values

if not ENV_FILE.is_file():
    raise SystemExit('Configuration locale absente : .env.local')
ENV = read_env(ENV_FILE)
DATA_ROOT = Path(os.environ.get('HESED_LOCAL_PREVIEW_DATA_DIR', str(ROOT / '.local-preview' / 'library-cards'))).resolve()
ASSET_ROOT = DATA_ROOT / 'assets'
DATA_FILE = DATA_ROOT / 'cards.json'
MAX_COVER_BYTES = 8 * 1024 * 1024
MAX_FILE_BYTES = 60 * 1024 * 1024
COVER_TYPES = {'image/jpeg': {'.jpg', '.jpeg'}, 'image/png': {'.png'}, 'image/webp': {'.webp'}, 'image/gif': {'.gif'}}
FILE_TYPES = {**COVER_TYPES, 'application/pdf': {'.pdf'}, 'application/msword': {'.doc'}, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {'.docx'}, 'application/vnd.ms-powerpoint': {'.ppt'}, 'application/vnd.openxmlformats-officedocument.presentationml.presentation': {'.pptx'}, 'application/vnd.ms-excel': {'.xls'}, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {'.xlsx'}, 'application/zip': {'.zip'}}
SUPABASE_URL = ENV.get('SUPABASE_URL', '')
SUPABASE_ANON_KEY = ENV.get('SUPABASE_ANON_KEY', '')
if not SUPABASE_URL.startswith('https://') or '.supabase.co' not in SUPABASE_URL or not SUPABASE_ANON_KEY:
    raise SystemExit('Configuration Supabase locale invalide dans .env.local')

def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')

def load_cards():
    try:
        value = json.loads(DATA_FILE.read_text(encoding='utf-8'))
        return value if isinstance(value, list) else []
    except FileNotFoundError:
        return []
    except (OSError, json.JSONDecodeError):
        return []

def save_cards(cards):
    DATA_ROOT.mkdir(parents=True, exist_ok=True)
    temporary = DATA_FILE.with_suffix('.tmp')
    temporary.write_text(json.dumps(cards, ensure_ascii=False, indent=2), encoding='utf-8')
    temporary.replace(DATA_FILE)

def safe_asset_name(value):
    name = str(value or '')
    return bool(name) and name not in {'.', '..'} and len(name) <= 180 and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', name) is not None and '/' not in name and '\\' not in name

def safe_display_name(value):
    name = str(value or '').strip()
    return bool(name) and len(name) <= 180 and Path(name.replace('\\', '/')).name == name and name not in {'.', '..'} and '\\r' not in name and '\\n' not in name

def asset_key_from_url(value):
    path = unquote(urlsplit(str(value or '')).path)
    prefix = '/__local_library_cards/'
    if not path.startswith(prefix):
        return None
    name = path[len(prefix):]
    return name if safe_asset_name(name) else None

def public_card(row):
    fields = ('id', 'title', 'description', 'cover_url', 'file_url', 'file_name', 'file_type', 'file_size', 'sort_order', 'status', 'published_at', 'created_at', 'updated_at')
    return {key: row.get(key) for key in fields}

def validate_card(payload, existing=None):
    current = dict(existing or {})
    current.update(payload if isinstance(payload, dict) else {})
    title = str(current.get('title') or '').strip()
    description = str(current.get('description') or '').strip()
    cover_url = str(current.get('cover_url') or '').strip()
    file_url = str(current.get('file_url') or '').strip()
    file_name = str(current.get('file_name') or '').strip()
    file_type = str(current.get('file_type') or '').split(';', 1)[0].lower().strip()
    status = str(current.get('status') or 'draft').lower().strip()
    cover_key = asset_key_from_url(cover_url)
    file_key = asset_key_from_url(file_url)
    try:
        file_size = int(current.get('file_size') or 0)
        sort_order = int(current.get('sort_order') or 0)
    except (TypeError, ValueError):
        raise ValueError('Taille ou ordre invalide.')
    if len(title) < 3 or len(title) > 140:
        raise ValueError('Le titre doit contenir entre 3 et 140 caractères.')
    if len(description) > 1200:
        raise ValueError('La description dépasse 1 200 caractères.')
    if not cover_key or not file_key or cover_key != file_key or not safe_display_name(file_name):
        raise ValueError('Chaque diapositive doit référencer une seule image à afficher et à télécharger.')
    if not (ASSET_ROOT / cover_key).is_file() or not (ASSET_ROOT / file_key).is_file():
        raise ValueError('Une ressource locale est introuvable.')
    if status not in {'draft', 'published', 'archived'}:
        raise ValueError('Statut invalide.')
    if file_type not in COVER_TYPES or Path(file_name).suffix.lower() not in COVER_TYPES[file_type]:
        raise ValueError('Format non autorisé : utilisez JPG, PNG, WEBP ou GIF.')
    if file_size <= 0 or file_size > MAX_COVER_BYTES:
        raise ValueError('Chaque image doit peser au maximum 8 Mio.')
    if (ASSET_ROOT / file_key).stat().st_size != file_size:
        raise ValueError('La taille déclarée ne correspond pas au fichier téléversé.')
    if sort_order < 0 or sort_order > 1000000:
        raise ValueError('Ordre d’affichage invalide.')
    now = now_iso()
    created_at = current.get('created_at') or now
    published_at = current.get('published_at')
    if status == 'published' and not published_at:
        published_at = now
    if status != 'published':
        published_at = None
    return {
        'id': str(current.get('id') or uuid.uuid4()), 'title': title,
        'description': description, 'cover_url': cover_url, 'cover_key': cover_key,
        'file_url': file_url, 'file_key': file_key, 'file_name': file_name,
        'file_type': file_type, 'file_size': file_size, 'status': status,
        'sort_order': sort_order, 'published_at': published_at,
        'created_at': created_at, 'updated_at': now
    }

class HesedPreviewHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def _json(self, status, value):
        body = json.dumps(value, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def _same_origin_admin(self):
        origin = urlsplit(self.headers.get('Origin', ''))
        host = self.headers.get('Host', '').lower()
        allowed = origin.scheme == 'http' and origin.hostname in {'localhost', '127.0.0.1'} and origin.netloc.lower() == host
        return allowed and self.headers.get('X-Hesed-Local-Admin') == 'true'

    def _read_json(self):
        try:
            size = int(self.headers.get('Content-Length') or '0')
        except ValueError:
            raise ValueError('Content-Length invalide.')
        if size <= 0 or size > 4 * 1024 * 1024:
            raise ValueError('Corps JSON vide ou trop volumineux.')
        raw = self.rfile.read(size)
        try:
            value = json.loads(raw.decode('utf-8'))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError('JSON invalide.')
        if not isinstance(value, dict) and not (isinstance(value, list) and 1 <= len(value) <= 10 and all(isinstance(item, dict) for item in value)):
            raise ValueError('Un objet JSON ou une sélection de 1 à 10 images est attendu.')
        return value

    def _is_hidden_path(self):
        parts = [part for part in unquote(urlsplit(self.path).path).split('/') if part]
        return any(part.startswith('.') or part in {'node_modules'} for part in parts)

    def _handle_supabase_config(self):
        body = (
            'window.HES_LOCAL_PREVIEW = true;' + chr(10)
            + 'window.HES_SUPABASE_URL = ' + json.dumps(SUPABASE_URL) + ';' + chr(10)
            + 'window.HES_SUPABASE_ANON_KEY = ' + json.dumps(SUPABASE_ANON_KEY) + ';' + chr(10)
            + 'window.HES_LOCAL_ADMIN_EMAIL = ' + json.dumps(ENV.get('HES_LOCAL_ADMIN_EMAIL', '')) + ';' + chr(10)
        ).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/javascript; charset=utf-8')
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def _handle_upload(self):
        if not self._same_origin_admin():
            self._json(403, {'error': 'LOCAL_ADMIN_REQUIRED'})
            return
        parts = urlsplit(self.path)
        prefix = '/api/local-library-card-files/'
        raw_name = unquote(parts.path[len(prefix):]) if parts.path.startswith(prefix) else ''
        if not safe_asset_name(raw_name):
            self._json(400, {'error': 'INVALID_FILENAME'})
            return
        kind = parse_qs(parts.query).get('kind', ['file'])[0]
        content_type = self.headers.get('Content-Type', '').split(';', 1)[0].lower().strip()
        allowed = COVER_TYPES if kind == 'cover' else FILE_TYPES if kind == 'file' else None
        if allowed is None or content_type not in allowed or Path(raw_name).suffix.lower() not in allowed[content_type]:
            self._json(415, {'error': 'UNSUPPORTED_FILE_TYPE'})
            return
        try:
            size = int(self.headers.get('Content-Length') or '0')
        except ValueError:
            size = 0
        limit = MAX_COVER_BYTES if kind == 'cover' else MAX_FILE_BYTES
        if size <= 0 or size > limit:
            self._json(413, {'error': 'FILE_SIZE_INVALID', 'max_bytes': limit})
            return
        data = self.rfile.read(size)
        if len(data) != size:
            self._json(400, {'error': 'INCOMPLETE_UPLOAD'})
            return
        ASSET_ROOT.mkdir(parents=True, exist_ok=True)
        target = ASSET_ROOT / raw_name
        if target.exists():
            self._json(409, {'error': 'FILE_ALREADY_EXISTS'})
            return
        target.write_bytes(data)
        self._json(201, {'key': raw_name, 'url': '/__local_library_cards/' + quote(raw_name), 'size': size, 'content_type': content_type})

    def _handle_cards_api(self):
        path = urlsplit(self.path).path
        if path == '/api/library-cards' and self.command == 'GET':
            rows = [public_card(row) for row in load_cards() if row.get('status') == 'published']
            rows.sort(key=lambda row: str(row.get('published_at') or ''), reverse=True)
            rows.sort(key=lambda row: int(row.get('sort_order') or 0))
            self._json(200, rows)
            return True
        if path.startswith('/api/admin/library-cards'):
            if not self._same_origin_admin():
                self._json(403, {'error': 'LOCAL_ADMIN_REQUIRED'})
                return True
            if path == '/api/admin/library-cards' and self.command == 'GET':
                rows = load_cards()
                rows.sort(key=lambda row: str(row.get('created_at') or ''), reverse=True)
                rows.sort(key=lambda row: int(row.get('sort_order') or 0))
                self._json(200, rows)
                return True
            if path == '/api/admin/library-cards' and self.command == 'POST':
                try:
                    payload = self._read_json()
                    batch = payload if isinstance(payload, list) else [payload]
                    created = [validate_card(item) for item in batch]
                except ValueError as error:
                    self._json(400, {'error': str(error)})
                    return True
                rows = load_cards()
                rows.extend(created)
                save_cards(rows)
                self._json(201, created if isinstance(payload, list) else created[0])
                return True
            prefix = '/api/admin/library-cards/'
            if path.startswith(prefix):
                card_id = path[len(prefix):]
                if not re.fullmatch(r'[0-9a-f-]{36}', card_id, re.I):
                    self._json(400, {'error': 'INVALID_CARD_ID'})
                    return True
                rows = load_cards()
                current = next((row for row in rows if row.get('id') == card_id), None)
                if current is None:
                    self._json(404, {'error': 'CARD_NOT_FOUND'})
                    return True
                if self.command == 'PATCH':
                    try:
                        updated = validate_card(self._read_json(), current)
                    except ValueError as error:
                        self._json(400, {'error': str(error)})
                        return True
                    rows = [updated if row.get('id') == card_id else row for row in rows]
                    save_cards(rows)
                    self._json(200, updated)
                    return True
                if self.command == 'DELETE':
                    rows = [row for row in rows if row.get('id') != card_id]
                    save_cards(rows)
                    for key in set((current.get('cover_key'), current.get('file_key'))):
                        if safe_asset_name(key):
                            try:
                                (ASSET_ROOT / key).unlink(missing_ok=True)
                            except OSError:
                                pass
                    self._json(200, {'ok': True, 'id': card_id})
                    return True
            self._json(405, {'error': 'METHOD_NOT_ALLOWED'})
            return True
        return False

    def _handle_asset(self):
        prefix = '/__local_library_cards/'
        path = unquote(urlsplit(self.path).path)
        if not path.startswith(prefix):
            return False
        name = path[len(prefix):]
        if not safe_asset_name(name):
            self.send_error(404, 'Not Found')
            return True
        target = ASSET_ROOT / name
        if not target.is_file():
            self.send_error(404, 'Not Found')
            return True
        data = target.read_bytes()
        content_type = mimetypes.guess_type(name)[0] or 'application/octet-stream'
        query = parse_qs(urlsplit(self.path).query)
        is_download = query.get('download', [''])[0] in {'1', 'true'}
        filename = str(query.get('filename', [name])[0])
        filename = Path(filename.replace('\\', '/')).name.replace('\r', '').replace('\n', '')[:180] or name
        ascii_name = re.sub(r'[^A-Za-z0-9._-]', '_', filename) or 'download'
        disposition = 'attachment' if is_download else 'inline'
        self.send_response(200)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Disposition', disposition + '; filename="' + ascii_name + '"; filename*=UTF-8\'\'' + quote(filename))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)
        return True

    def do_GET(self):
        if self._is_hidden_path():
            self.send_error(404, 'Not Found')
            return
        path = urlsplit(self.path).path
        if path == '/api/supabase-config.js':
            self._handle_supabase_config()
        elif self._handle_cards_api():
            return
        elif self._handle_asset():
            return
        else:
            super().do_GET()

    def do_HEAD(self):
        if self._is_hidden_path():
            self.send_error(404, 'Not Found')
            return
        if urlsplit(self.path).path == '/api/supabase-config.js':
            self._handle_supabase_config()
        elif self._handle_asset():
            return
        else:
            super().do_HEAD()

    def do_POST(self):
        if not self._handle_cards_api():
            self.send_error(404, 'Not Found')

    def do_PATCH(self):
        if not self._handle_cards_api():
            self.send_error(404, 'Not Found')

    def do_DELETE(self):
        if not self._handle_cards_api():
            self.send_error(404, 'Not Found')

    def do_PUT(self):
        if urlsplit(self.path).path.startswith('/api/local-library-card-files/'):
            self._handle_upload()
        else:
            self.send_error(404, 'Not Found')

    def list_directory(self, path):
        self.send_error(403, 'Directory listing disabled')
        return None

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        print('[Hesed preview] ' + (fmt % args), flush=True)

port = int(os.environ.get('PORT', '8080'))
server = ThreadingHTTPServer(('0.0.0.0', port), HesedPreviewHandler)
print(f'Hesed local preview ready on http://localhost:{port}', flush=True)
print(f'Project root: {ROOT}', flush=True)
server.serve_forever()
