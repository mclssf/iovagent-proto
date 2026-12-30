import { spawn } from 'node:child_process';

// The development bridge uses the prototype platform's existing server-side provider.
// Only the input JSON travels over SSH. The provider credential stays on that host.
const remoteBridge = `
import json
import sys
import tomllib
from pathlib import Path
from urllib.request import Request, HTTPRedirectHandler, build_opener
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
home = Path.home() / ".config/llm-wiki-agent"
config = tomllib.loads((home / "codex/config.toml").read_text())
provider = config["model_providers"]["company"]
keyfile = home / "company-key"
if provider["wire_api"] != "responses" or keyfile.stat().st_mode & 0o077:
    raise ValueError("Model configuration unavailable")
key = keyfile.read_text().strip()
prefix = provider.get("env_key", "") + "="
if key.startswith(prefix):
    key = key.split("=", 1)[1].strip().strip(chr(34)).strip(chr(39))
body = json.load(sys.stdin)
body["model"] = config["model"]
request = Request(provider["base_url"].rstrip("/") + "/responses", data=json.dumps(body).encode(),
    headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"}, method="POST")
with build_opener(NoRedirect()).open(request, timeout=36) as response:
    sys.stdout.buffer.write(response.read(1000000))
`;
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

function callSsh(host, body) {
  return new Promise((resolve, reject) => {
    const child = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', host, 'python3', '-c', quote(remoteBridge)],
      { stdio: ['pipe', 'pipe', 'ignore'], signal: AbortSignal.timeout(43_000) });
    let result = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { result += chunk; });
    child.stdin.on('error', reject);
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve(result);
      else reject(new Error('Company model bridge failed'));
    });
    child.stdin.end(JSON.stringify(body));
  });
}

async function callModel(env, body, bridge) {
  if (bridge) return JSON.parse(await callSsh(bridge, body));
  const response = await fetch(env.DIGITAL_EMPLOYEE_MODEL_BASE_URL.replace(/\/$/, '') + '/responses', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(36_000),
    headers: { Authorization: `Bearer ${env.DIGITAL_EMPLOYEE_MODEL_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, model: env.DIGITAL_EMPLOYEE_MODEL_NAME }),
  });
  if (!response.ok) throw new Error('Company model request failed');
  return response.json();
}

async function readRequest(request, maxBody) {
  if (request.body !== undefined) return typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > maxBody) throw new Error('Body too large');
    chunks.push(bytes);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createCompanyModelHandler(env, { allowSsh = false, instructions, schemaName, fields, prepare, decode, maxBody = 8192, maxTokens = 1250 }) {
  const bridge = allowSsh && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(env.DIGITAL_EMPLOYEE_MODEL_SSH_HOST ?? '')
    ? env.DIGITAL_EMPLOYEE_MODEL_SSH_HOST : '';
  const configured = Boolean(bridge || (env.DIGITAL_EMPLOYEE_MODEL_BASE_URL && env.DIGITAL_EMPLOYEE_MODEL_API_KEY && env.DIGITAL_EMPLOYEE_MODEL_NAME));
  let inflight = 0;
  return async (request, response) => {
    function send(status, body) {
      response.statusCode = status;
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      response.end(JSON.stringify(body));
    }

    if (request.method === 'GET') return send(200, { configured });
    if (request.method !== 'POST') return send(405, { error: 'method_not_allowed' });
    if (!request.headers['content-type']?.startsWith('application/json')
      || request.headers['sec-fetch-site'] === 'cross-site') return send(415, { error: 'invalid_request' });
    if (!configured) return send(503, { error: 'model_not_configured' });
    if (inflight >= 2) return send(429, { error: 'model_busy' });

    let payload;
    try {
      payload = prepare(await readRequest(request, maxBody));
    } catch {
      return send(400, { error: 'invalid_input' });
    }
    if (inflight >= 2) return send(429, { error: 'model_busy' });
    inflight++;
    try {
      const body = {
        instructions, input: JSON.stringify(payload), store: false, reasoning: { effort: 'low' }, max_output_tokens: maxTokens,
        text: { format: { type: 'json_schema', name: schemaName, strict: true,
          schema: { type: 'object', properties: fields, required: Object.keys(fields), additionalProperties: false } } },
      };
      const output = await callModel(env, body, bridge);
      if (output.status !== 'completed') throw new Error('Company model output incomplete');
      const raw = output.output.filter(item => item.type === 'message')
        .flatMap(item => item.content).filter(item => item.type === 'output_text').map(item => item.text).join('');
      return send(200, decode(JSON.parse(raw)));
    } catch {
      return send(502, { error: 'model_unavailable' });
    } finally {
      inflight--;
    }
  };
}
