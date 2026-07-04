#!/usr/bin/env node
// Blade Links LSP: definition de funcoes JS (public/) e documentLink de asset()
// a partir de views Blade. Protocolo LSP minimo sobre stdio, sem dependencias.

const fs = require('fs');
const path = require('path');

let rootPath = null;
const documents = new Map(); // uri -> text

// ---------- framing ----------
let buffer = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (true) {
    const headerEnd = buffer.indexOf('\r\n\r\n');
    if (headerEnd === -1) return;
    const header = buffer.slice(0, headerEnd).toString('ascii');
    const m = header.match(/Content-Length: (\d+)/i);
    if (!m) { buffer = buffer.slice(headerEnd + 4); continue; }
    const len = parseInt(m[1], 10);
    const start = headerEnd + 4;
    if (buffer.length < start + len) return;
    const body = buffer.slice(start, start + len).toString('utf8');
    buffer = buffer.slice(start + len);
    let msg;
    try { msg = JSON.parse(body); } catch { continue; }
    try { handle(msg); } catch (e) {
      if (msg.id !== undefined) respondError(msg.id, -32603, String(e && e.stack || e));
    }
  }
});

function send(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}
function respond(id, result) { send({ jsonrpc: '2.0', id, result }); }
function respondError(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }

// ---------- helpers ----------
function uriToPath(uri) {
  return decodeURIComponent(uri.replace(/^file:\/\//, ''));
}
function pathToUri(p) {
  return 'file://' + p.split(path.sep).map(encodeURIComponent).join('/').replace(/^/, '');
}
function offsetToPosition(text, offset) {
  let line = 0, last = 0;
  for (let i = 0; i < offset; i++) {
    if (text.charCodeAt(i) === 10) { line++; last = i + 1; }
  }
  return { line, character: offset - last };
}
function positionToOffset(text, pos) {
  let line = 0, i = 0;
  while (line < pos.line && i < text.length) {
    if (text.charCodeAt(i) === 10) line++;
    i++;
  }
  return i + pos.character;
}

// ---------- JS index ----------
const SKIP_DIRS = new Set(['node_modules', 'vendor', '.git']);
function listJsFiles(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) listJsFiles(path.join(dir, e.name), out);
    } else if (e.name.endsWith('.js') && !e.name.endsWith('.min.js')) {
      out.push(path.join(dir, e.name));
    }
  }
  return out;
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function findJsDefinitions(name) {
  if (!rootPath) return [];
  const publicDir = path.join(rootPath, 'public');
  const n = escapeRe(name);
  const defRe = new RegExp(
    `(?:^|[^.\\w$])(` +
      `function\\s+${n}\\s*\\(` +                          // function f(
      `|(?:const|let|var)\\s+${n}\\s*=` +                  // const f =
      `|window\\.${n}\\s*=` +                              // window.f =
      `|${n}\\s*[:=]\\s*(?:async\\s+)?(?:function\\b|\\()` + // f: function / f = () =>
    `)`, 'g');

  const results = [];
  for (const file of listJsFiles(publicDir)) {
    let stat;
    try { stat = fs.statSync(file); } catch { continue; }
    if (stat.size > 2 * 1024 * 1024) continue;
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    if (!text.includes(name)) continue;
    let m;
    defRe.lastIndex = 0;
    while ((m = defRe.exec(text)) !== null) {
      const defStart = m.index + m[0].indexOf(m[1]);
      const start = offsetToPosition(text, defStart);
      results.push({
        uri: pathToUri(file),
        range: { start, end: { line: start.line, character: start.character + m[1].length } },
      });
      if (results.length >= 50) return results;
    }
  }
  return results;
}

// ---------- documentLink ----------
function documentLinks(text) {
  if (!rootPath) return [];
  const links = [];
  const patterns = [
    /(?:asset|mix|secure_asset)\(\s*['"]([^'"]+)['"]/g, // asset('...')
    /(?:src|href)\s*=\s*['"]((?:\/)?assets\/[^'"{}<>]+)['"]/g, // src="assets/..."
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const rel = m[1].replace(/^\//, '').split('?')[0];
      const target = path.join(rootPath, 'public', rel);
      if (!fs.existsSync(target)) continue;
      const valStart = m.index + m[0].indexOf(m[1]);
      const start = offsetToPosition(text, valStart);
      links.push({
        range: { start, end: { line: start.line, character: start.character + m[1].length } },
        target: pathToUri(target),
      });
    }
  }
  return links;
}

// ---------- handlers ----------
function handle(msg) {
  const { id, method, params } = msg;
  switch (method) {
    case 'initialize': {
      if (params.rootUri) rootPath = uriToPath(params.rootUri);
      else if (params.rootPath) rootPath = params.rootPath;
      else if (params.workspaceFolders && params.workspaceFolders[0]) {
        rootPath = uriToPath(params.workspaceFolders[0].uri);
      }
      respond(id, {
        capabilities: {
          textDocumentSync: 1, // full
          definitionProvider: true,
          documentLinkProvider: { resolveProvider: false },
        },
        serverInfo: { name: 'blade-links', version: '0.1.0' },
      });
      break;
    }
    case 'initialized':
      break;
    case 'textDocument/didOpen':
      documents.set(params.textDocument.uri, params.textDocument.text);
      break;
    case 'textDocument/didChange': {
      const changes = params.contentChanges;
      if (changes.length) documents.set(params.textDocument.uri, changes[changes.length - 1].text);
      break;
    }
    case 'textDocument/didClose':
      documents.delete(params.textDocument.uri);
      break;
    case 'textDocument/documentLink': {
      const text = documents.get(params.textDocument.uri) || '';
      respond(id, documentLinks(text));
      break;
    }
    case 'textDocument/definition': {
      const text = documents.get(params.textDocument.uri) || '';
      const offset = positionToOffset(text, params.position);
      const wordRe = /[A-Za-z_$][\w$]*/g;
      let word = null, m;
      while ((m = wordRe.exec(text)) !== null) {
        if (m.index <= offset && offset <= m.index + m[0].length) { word = m[0]; break; }
        if (m.index > offset) break;
      }
      respond(id, word ? findJsDefinitions(word) : null);
      break;
    }
    case 'shutdown':
      respond(id, null);
      break;
    case 'exit':
      process.exit(0);
      break;
    default:
      if (id !== undefined) respondError(id, -32601, `Method not found: ${method}`);
  }
}
