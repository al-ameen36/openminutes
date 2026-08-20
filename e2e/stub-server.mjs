import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const transcript = readFileSync(resolve(here, 'stub-transcript.json'), 'utf8');
const minutes = JSON.parse(readFileSync(resolve(here, 'stub-minutes.json'), 'utf8'));

const PORT = 9999;

function writeJson(res, status, body) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(data);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const { pathname } = url;

  if (!req.headers.authorization) {
    writeJson(res, 401, { error: 'missing authorization header' });
    return;
  }

  if (req.method === 'POST' && pathname === '/jobs') {
    req.on('data', () => {});
    req.on('end', () => {
      writeJson(res, 200, { id: 'stub-job-1' });
    });
    return;
  }

  const statusMatch = pathname.match(/^\/jobs\/([^/]+)$/);
  if (req.method === 'GET' && statusMatch) {
    writeJson(res, 200, { job: { status: 'done' } });
    return;
  }

  const transcriptMatch = pathname.match(/^\/jobs\/([^/]+)\/transcript$/);
  if (req.method === 'GET' && transcriptMatch) {
    writeJson(res, 200, transcript);
    return;
  }

  if (req.method === 'DELETE' && statusMatch) {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'POST' && pathname === '/v1/chat/completions') {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = {};
      }
      writeJson(res, 200, {
        id: 'chatcmpl-stub',
        object: 'chat.completion',
        model: body.model ?? 'stub',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: JSON.stringify(minutes) },
            finish_reason: 'stop',
          },
        ],
      });
    });
    return;
  }

  writeJson(res, 404, { error: `no stub route for ${req.method} ${pathname}` });
});

server.listen(PORT, () => {
  console.log(`stub server listening on http://localhost:${PORT}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
