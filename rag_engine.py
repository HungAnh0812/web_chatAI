from __future__ import annotations

import hashlib
import json
import math
import re
import sqlite3
import threading
import unicodedata
import uuid
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Iterable, List, Tuple

from docx import Document
from openpyxl import load_workbook

BASE = Path(__file__).resolve().parent
DB_PATH = BASE / 'knowledge' / 'knowledge.sqlite3'
UPLOADS = BASE / 'knowledge' / 'uploads'
MAX_FILE_SIZE = 8 * 1024 * 1024
MAX_TOTAL_TEXT = 600_000
VALID_EXTENSIONS = {'.txt', '.docx', '.xlsx'}
_LOCK = threading.RLock()


def init_db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    UPLOADS.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(str(DB_PATH), timeout=15) as db:
        db.execute('PRAGMA foreign_keys=ON')
        db.execute('''CREATE TABLE IF NOT EXISTS documents (
            id TEXT PRIMARY KEY, filename TEXT NOT NULL, storage_name TEXT NOT NULL,
            extension TEXT NOT NULL, file_size INTEGER NOT NULL,
            sha256 TEXT NOT NULL, uploaded_at TEXT NOT NULL,
            public INTEGER NOT NULL DEFAULT 0, chunks_count INTEGER NOT NULL DEFAULT 0
        )''')
        db.execute('''CREATE TABLE IF NOT EXISTS chunks (
            id INTEGER PRIMARY KEY AUTOINCREMENT, document_id TEXT NOT NULL,
            ordinal INTEGER NOT NULL, location TEXT NOT NULL, content TEXT NOT NULL,
            FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
        )''')
        db.commit()


def connect():
    db = sqlite3.connect(str(DB_PATH), timeout=15)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    return db


def to_safe_text(value) -> str:
    if value is None:
        return ''
    if isinstance(value, datetime):
        return value.isoformat()
    return re.sub(r'\s+', ' ', str(value)).strip()[:2500]


def extract_records(path: Path, ext: str) -> List[Tuple[str, str]]:
    """Return (source_location, text); retain Word paragraph/table or Excel sheet/row."""
    records = []
    amount = 0

    def append(location: str, text: str):
        nonlocal amount
        clean = re.sub(r'[\t ]+', ' ', str(text)).strip()
        if not clean:
            return
        amount += len(clean)
        if amount > MAX_TOTAL_TEXT:
            raise ValueError('Tài liệu chứa quá nhiều chữ (giới hạn 600.000 ký tự).')
        records.append((location, clean))

    if ext == '.txt':
        raw = path.read_bytes()
        contents = None
        for enc in ('utf-8-sig', 'utf-8', 'cp1258'):
            try:
                contents = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if contents is None:
            raise ValueError('TXT không đọc được. Hãy lưu lại ở UTF-8.')
        for n, line in enumerate(contents.splitlines(), 1):
            append(f'Dòng {n}', line)

    elif ext == '.docx':
        doc = Document(str(path))
        # Preserve readable identifiers for both body text and table rows.
        for i, par in enumerate(doc.paragraphs, 1):
            append(f'Đoạn {i}', par.text)
        for t, table in enumerate(doc.tables, 1):
            for r, row in enumerate(table.rows, 1):
                values = [to_safe_text(cell.text) for cell in row.cells]
                append(f'Bảng {t}, hàng {r}', ' | '.join(v for v in values if v))

    elif ext == '.xlsx':
        book = load_workbook(str(path), read_only=True, data_only=True)
        try:
            for sheet in book.worksheets[:20]:
                heading = []
                for number, row in enumerate(sheet.iter_rows(values_only=True), 1):
                    if number > 4000:
                        break
                    values = [to_safe_text(c) for c in row[:32]]
                    if not any(values):
                        continue
                    if not heading:
                        heading = values
                        append(f'Sheet {sheet.title}, hàng {number}', ' | '.join(x for x in values if x))
                        continue
                    parts = []
                    for i, value in enumerate(values):
                        if not value:
                            continue
                        key = heading[i] if i < len(heading) and heading[i] else f'Cột {i + 1}'
                        parts.append(f'{key}: {value}')
                    append(f'Sheet {sheet.title}, hàng {number}', ' | '.join(parts))
        finally:
            book.close()
    else:
        raise ValueError('Chỉ chấp nhận TXT, DOCX và XLSX.')
    if not records:
        raise ValueError('Không tìm thấy nội dung chữ. Bản scan/ảnh chưa được OCR.')
    return records


def chunk_records(records: List[Tuple[str, str]], max_chars=850) -> List[Tuple[str, str]]:
    result = []
    current = []
    current_length = 0

    def flush():
        nonlocal current, current_length
        if current:
            first, last = current[0][0], current[-1][0]
            loc = first if first == last else f'{first} – {last}'
            result.append((loc, '\n'.join(text for _, text in current)))
        current = []
        current_length = 0

    for loc, text in records:
        # Split unusually long paragraphs/cells with overlap to avoid losing content.
        pieces = []
        if len(text) > max_chars:
            step = max_chars - 120
            for start in range(0, len(text), step):
                piece = text[start:start + max_chars]
                if piece:
                    pieces.append((f'{loc}, ký tự {start + 1}–{start + len(piece)}', piece))
                if start + max_chars >= len(text):
                    break
        else:
            pieces = [(loc, text)]
        for subloc, piece in pieces:
            if current and current_length + len(piece) + 1 > max_chars:
                flush()
            current.append((subloc, piece))
            current_length += len(piece) + 1
    flush()
    return result


def list_documents():
    init_db()
    with connect() as db:
        rows = db.execute('SELECT id, filename, extension, file_size, uploaded_at, public, chunks_count FROM documents ORDER BY uploaded_at DESC').fetchall()
    return [{**dict(row), 'public': bool(row['public'])} for row in rows]


def add_document(upload, public=False) -> dict:
    """upload: werkzeug FileStorage. Validate/read before inserting SQL."""
    init_db()
    name = Path((upload.filename or '').replace('\\', '/')).name.strip()
    ext = Path(name).suffix.lower()
    if not name or len(name) > 160 or ext not in VALID_EXTENSIONS:
        raise ValueError('Tên file không hợp lệ. Chỉ nhận .txt, .docx, .xlsx.')
    with _LOCK:
        with connect() as db:
            count = db.execute('SELECT count(*) FROM documents').fetchone()[0]
        if count >= 80:
            raise ValueError('Kho dữ liệu demo tối đa 80 tài liệu.')
        content = upload.stream.read(MAX_FILE_SIZE + 1)
        if not content or len(content) > MAX_FILE_SIZE:
            raise ValueError('File trống hoặc vượt quá 8 MB.')
        sha = hashlib.sha256(content).hexdigest()
        with connect() as db:
            if db.execute('SELECT id FROM documents WHERE sha256=?', (sha,)).fetchone():
                raise ValueError('Tài liệu có cùng nội dung đã được tải lên trước đó.')
        doc_id = uuid.uuid4().hex
        storage_name = doc_id + ext
        path = UPLOADS / storage_name
        path.write_bytes(content)
        try:
            records = extract_records(path, ext)
            chunks = chunk_records(records)
            if len(chunks) > 1500:
                raise ValueError('Tài liệu vượt quá 1.500 đoạn, hãy tách nhỏ.')
            now = datetime.now(timezone.utc).isoformat(timespec='seconds')
            with connect() as db:
                db.execute('''INSERT INTO documents
                    (id,filename,storage_name,extension,file_size,sha256,uploaded_at,public,chunks_count)
                    VALUES (?,?,?,?,?,?,?,?,?)''',
                    (doc_id,name,storage_name,ext,len(content),sha,now,int(bool(public)),len(chunks)))
                db.executemany('INSERT INTO chunks(document_id,ordinal,location,content) VALUES (?,?,?,?)',
                               [(doc_id,i,loc,text) for i,(loc,text) in enumerate(chunks, 1)])
                db.commit()
        except Exception:
            path.unlink(missing_ok=True)
            raise
        _RETRIEVER.invalidate()
        return {'id':doc_id, 'filename':name, 'public':bool(public), 'chunks_count':len(chunks)}


def update_visibility(doc_id, public):
    with _LOCK, connect() as db:
        result = db.execute('UPDATE documents SET public=? WHERE id=?', (int(bool(public)), doc_id))
        db.commit()
        if result.rowcount == 0:
            raise LookupError('Không tìm thấy tài liệu.')
    _RETRIEVER.invalidate()


def delete_document(doc_id):
    with _LOCK, connect() as db:
        row = db.execute('SELECT storage_name FROM documents WHERE id=?', (doc_id,)).fetchone()
        if not row:
            raise LookupError('Không tìm thấy tài liệu.')
        db.execute('DELETE FROM documents WHERE id=?', (doc_id,))
        db.commit()
        (UPLOADS / row['storage_name']).unlink(missing_ok=True)
    _RETRIEVER.invalidate()


def preview_document(doc_id):
    with connect() as db:
        row = db.execute('SELECT filename FROM documents WHERE id=?', (doc_id,)).fetchone()
        if not row:
            raise LookupError('Không tìm thấy tài liệu.')
        chunks = db.execute('SELECT location,content FROM chunks WHERE document_id=? ORDER BY ordinal LIMIT 8', (doc_id,)).fetchall()
    return {'filename':row['filename'], 'parts':[dict(x) for x in chunks]}


def catalog_passages(catalog: dict) -> list:
    passages = []
    store = catalog.get('store', {})
    fields = ['name','tagline','intro','story','phone','address','openingHours','note']
    store_facts = '\n'.join(f'{k}: {store[k]}' for k in fields if store.get(k))
    passages.append(dict(doc_id='catalog', filename='data.js', location='Thông tin cửa hàng', content=store_facts))
    for product in catalog.get('products', []):
        fields = ['name','subtitle','description','ingredients','storage','unit','price']
        desc = '\n'.join(f'{k}: {product[k]}' for k in fields if product.get(k) is not None and product.get(k) != '')
        passages.append(dict(doc_id='catalog', filename='data.js',location=f'Sản phẩm {product.get("name","")}',content=desc))
    for i, faq in enumerate(catalog.get('faq', []), 1):
        passages.append(dict(doc_id='catalog',filename='data.js',location=f'FAQ {i}',content='Hỏi: '+faq.get('question','')+'\nĐáp: '+faq.get('answer','')))
    return passages


def fold(text: str) -> str:
    txt = unicodedata.normalize('NFD', text.lower())
    txt = ''.join(c for c in txt if unicodedata.category(c) != 'Mn').replace('đ','d')
    return re.sub(r'\s+', ' ', txt).strip()


def words(text: str) -> list:
    return re.findall(r'[a-z0-9]+', fold(text))


def chargrams(text: str) -> list:
    clean = re.sub(r'[^a-z0-9 ]+', ' ', fold(text))
    clean = re.sub(' +', ' ', clean)
    # Tri- and four-grams for Vietnamese with and without diacritics
    return [clean[i:i+n] for n in (3,4) for i in range(max(0,len(clean)-n+1)) if clean[i:i+n].strip()]


class HybridRetriever:
    """Local BM25 + sparse char-TFIDF cosine; exact source locations are retained."""
    def __init__(self):
        self._lock = threading.RLock()
        self._cache_version = 0
        self._loaded_version = -1
        self._docs = []
        self._word_bags = []
        self._idf = {}
        self._lengths = []
        self._avglen = 1
        self._char_vecs = []
        self._char_idf = {}
        self._catalog_hash = None
        self._db_path = None
        self._bundle = None

    def invalidate(self):
        with self._lock:
            self._cache_version += 1

    def _ensure(self, catalog: dict):
        # Cache vector index until a document changes or data.js content changes.
        digest = hashlib.sha256(json.dumps(catalog,ensure_ascii=False,sort_keys=True,default=str).encode('utf-8')).hexdigest()
        with self._lock:
            if (self._bundle is not None and self._loaded_version == self._cache_version
                    and self._catalog_hash == digest and self._db_path == str(DB_PATH)):
                return self._bundle
        with connect() as db:
            rows = db.execute('''SELECT d.id AS doc_id,d.filename,c.location,c.content
                  FROM chunks c JOIN documents d ON d.id=c.document_id
                  WHERE d.public=1 ORDER BY d.uploaded_at,c.ordinal''').fetchall()
        documents = [dict(x) for x in rows] + catalog_passages(catalog)
        # Small local knowledge bases -> cheap to build; guarantees changes in data.js are reflected.
        word_bags = [Counter(words(x['content'])) for x in documents]
        lengths = [sum(bag.values()) for bag in word_bags]
        df = Counter()
        for bag in word_bags:
            df.update(bag.keys())
        n = len(documents)
        idf = {term: math.log(1 + (n-freq+0.5)/(freq+0.5)) for term,freq in df.items()}
        char_counts = [Counter(chargrams(x['content'])) for x in documents]
        char_df = Counter()
        for bag in char_counts:
            char_df.update(bag.keys())
        c_idf = {term: math.log((1+n)/(1+freq))+1 for term,freq in char_df.items()}
        weighted = []
        for bag in char_counts:
            vals = {g:(1+math.log(freq))*c_idf[g] for g,freq in bag.items()}
            norm = math.sqrt(sum(w*w for w in vals.values())) or 1
            weighted.append({g:w/norm for g,w in vals.items()})
        bundle = (documents, word_bags, lengths, idf, weighted, c_idf)
        with self._lock:
            self._bundle = bundle
            self._loaded_version = self._cache_version
            self._catalog_hash = digest
            self._db_path = str(DB_PATH)
        return bundle

    def search(self, query: str, catalog: dict, top_k=5) -> List[dict]:
        documents, bags, lens, idf, char_vecs, char_idf = self._ensure(catalog)
        if not documents:
            return []
        query_words = set(words(query))
        # Avoid letting generic Vietnamese question particles dominate relevance.
        stopwords = {'toi','ban','minh','la','co','khong','mot','cua','cho','hoi','gi','nao',
                     'nhung','cac','the','nao','hay','ve','tai','o','voi','duoc','khi',
                     'thong','tin','biet','toi','muon','da','roi','vay','nhe','nhieu','bao','may'}
        core_words = {word for word in query_words if word not in stopwords and len(word)>1}
        domain_words = {'banh','moc','vi','tiem','gia','san','pham','hang','cong','thuc',
                        'luong','lien','ky','tu','son','tra','hat','sen','biscotti'}
        coverage_requirement = 0.42 if core_words.intersection(domain_words) else 0.55
        q_chars = Counter(chargrams(query))
        q_vec = {g:(1+math.log(freq))*char_idf.get(g, 1) for g,freq in q_chars.items()}
        norm = math.sqrt(sum(v*v for v in q_vec.values())) or 1
        q_vec = {g:v/norm for g,v in q_vec.items()}
        avg_len = sum(lens)/max(1,len(lens)) or 1
        scored = []
        for i, item in enumerate(documents):
            bm25 = 0.0
            for term in query_words:
                frequency = bags[i].get(term, 0)
                if frequency:
                    bm25 += idf.get(term,0)*frequency*2.2/(frequency+1.2*(0.25+0.75*lens[i]/avg_len))
            cv = char_vecs[i]
            cosine = sum(qv*cv.get(g,0) for g,qv in q_vec.items())
            if core_words:
                coverage = len(core_words.intersection(bags[i])) / len(core_words)
                if coverage < coverage_requirement:
                    continue
            if not (bm25 > 0.22 or cosine >= 0.095):
                continue
            scored.append((bm25,cosine,item))
        if not scored:
            return []
        max_bm = max(s[0] for s in scored) or 1
        scored = sorted(scored, key=lambda a: 0.55*(a[0]/max_bm) + 0.45*a[1], reverse=True)
        selected = []
        per_doc = Counter()
        for b,c,doc in scored:
            # Skip mostly unrelated passages with tiny lexical overlap.
            if c < 0.09 and b < 0.45:
                continue
            key = doc['doc_id']
            if per_doc[key] >= 3:
                continue
            per_doc[key] += 1
            selected.append({**doc, 'score': round(0.55*(b/max_bm)+0.45*c,4),
                             'bm25':round(b,3), 'cosine':round(c,3)})
            if len(selected) >= top_k:
                break
        return selected


_RETRIEVER = HybridRetriever()


def search_knowledge(query, catalog, top_k=5):
    init_db()
    return _RETRIEVER.search(query, catalog, top_k)
