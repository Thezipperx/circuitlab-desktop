'use strict';
// The Model Context Protocol, without anything of CircuitLab: messages come in as text lines and answers go out
// the same way. There are two generations of it and each request says which one it speaks:
//  - from 2026-07-28 on there is no handshake: every request brings its version in `_meta`;
//  - the earlier ones start with `initialize`, and that answer settles the version for the rest.
const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const META = 'io.modelcontextprotocol/';
const PARSE = -32700, INVALID = -32600, UNKNOWN = -32601, PARAMS = -32602, INTERNAL = -32603, VERSION = -32022;
// How long a client may keep the lists: they only change with another version of the program.
const HOUR = 3600e3;

class ProtocolError extends Error { constructor(code, message, data) { super(message); this.code = code; this.data = data; } }

/** `tools` is the list that clients see. `callTool(name, args, {signal, progress})` answers a tool result, or throws
 * for what went wrong inside of it. `prompts` and `resources` are optional: {list, get} and {list, read}. */
function createProtocol({ info, instructions, tools, callTool, prompts, resources, send }) {
  const running = new Map();
  const capabilities = { tools: {}, ...(prompts ? { prompts: {} } : {}), ...(resources ? { resources: {} } : {}) };
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  const methods = {
    'tools/list': () => ({ keep: HOUR, result: { tools } }),
    'tools/call': async (params, context) => {
      if (typeof params.name !== 'string' || !tools.some(tool => tool.name === params.name)) throw new ProtocolError(PARAMS, 'No existe la herramienta ' + params.name + '.');
      if (params.arguments !== undefined && !object(params.arguments)) throw new ProtocolError(PARAMS, 'arguments debe ser un objeto.');
      // What fails inside a tool is an answer that the model reads and mends, not an error of the protocol.
      try { return { result: await callTool(params.name, params.arguments || {}, context) }; } catch (failure) { return { result: { content: [{ type: 'text', text: failure?.message || String(failure) }], isError: true } }; }
    },
    ...(prompts ? {
      'prompts/list': () => ({ keep: HOUR, result: { prompts: prompts.list } }),
      'prompts/get': params => { const found = prompts.get(params.name, params.arguments || {}); if (!found) throw new ProtocolError(PARAMS, 'No existe el pedido ' + params.name + '.'); return { result: found }; },
    } : {}),
    ...(resources ? {
      'resources/list': () => ({ keep: HOUR, result: { resources: resources.list } }),
      'resources/templates/list': () => ({ keep: HOUR, result: { resourceTemplates: [] } }),
      'resources/read': async (params, context) => {
        const found = resources.list.find(r => r.uri === params.uri);
        if (!found) throw new ProtocolError(context.modern ? PARAMS : -32002, 'No existe el recurso ' + params.uri + '.', { uri: params.uri });
        return { keep: 0, result: { contents: [{ uri: found.uri, mimeType: found.mimeType, text: await resources.read(found.uri, context) }] } };
      },
    } : {}),
  };

  /** What only one of the generations has. */
  const legacyOnly = {
    initialize: params => ({ result: { protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities, serverInfo: info, instructions } }),
    ping: () => ({ result: {} }),
  };
  const modernOnly = { 'server/discover': () => ({ keep: HOUR, result: { supportedVersions: MODERN, capabilities, instructions } }) };

  function generation(method, params) {
    const meta = params._meta, version = object(meta) ? meta[META + 'protocolVersion'] : undefined;
    if (version === undefined) { if (Object.hasOwn(modernOnly, method)) throw new ProtocolError(PARAMS, `Falta ${META}protocolVersion en _meta.`); return false; }
    if (!MODERN.includes(version)) throw new ProtocolError(VERSION, 'Unsupported protocol version', { supported: MODERN, requested: version });
    if (!object(meta[META + 'clientCapabilities'])) throw new ProtocolError(PARAMS, `Falta ${META}clientCapabilities en _meta.`);
    return true;
  }
  /** The answer to a request, or null when nobody waits for it any more. */
  async function answer({ id, method, params = {} }) {
    const control = new AbortController();
    try {
      if (!object(params)) throw new ProtocolError(PARAMS, 'params debe ser un objeto.');
      const modern = generation(method, params), table = { ...methods, ...(modern ? modernOnly : legacyOnly) };
      if (!Object.hasOwn(table, method)) throw new ProtocolError(UNKNOWN, 'Método no disponible: ' + method);
      running.set(id, control);
      const token = object(params._meta) ? params._meta.progressToken : undefined;
      let last = -Infinity;
      const progress = token === undefined ? null : (value, total, message) => {
        // It only moves forward, and nothing more is said of a request that is over.
        if (!running.has(id) || control.signal.aborted || !(value > last)) return;
        last = value; send({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, progress: value, ...(total === undefined ? {} : { total }), ...(message ? { message } : {}) } });
      };
      const { result, keep } = await table[method](params, { signal: control.signal, progress, modern });
      if (control.signal.aborted) return null;
      if (!modern) return { jsonrpc: '2.0', id, result };
      return { jsonrpc: '2.0', id, result: { resultType: 'complete', ...result, ...(keep === undefined ? {} : { ttlMs: keep, cacheScope: 'private' }), _meta: { ...result._meta, [META + 'serverInfo']: { name: info.name, version: info.version } } } };
    } catch (failure) {
      if (control.signal.aborted) return null;
      const known = failure instanceof ProtocolError;
      return { jsonrpc: '2.0', id, error: { code: known ? failure.code : INTERNAL, message: failure?.message || String(failure), ...(known && failure.data !== undefined ? { data: failure.data } : {}) } };
    } finally { running.delete(id); }
  }
  function notice({ method, params }) { if (method === 'notifications/cancelled') running.get(params?.requestId)?.abort(); }
  /** One message: its answer, or null if it takes none. */
  function take(message) {
    const id = object(message) && ['string', 'number'].includes(typeof message.id) ? message.id : undefined;
    const invalid = text => ({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: { code: INVALID, message: text } });
    if (!object(message) || message.jsonrpc !== '2.0') return invalid('No es un mensaje JSON-RPC 2.0.');
    if (typeof message.method !== 'string') return 'result' in message || 'error' in message ? null : invalid('Falta method.');
    if (!('id' in message)) { notice(message); return null; }
    if (id === undefined) return invalid('id debe ser un texto o un número.');
    if (running.has(id)) return invalid('Ya hay un pedido en curso con ese id.');
    return answer(message);
  }
  async function receive(line) {
    let message;
    try { message = JSON.parse(line); } catch { send({ jsonrpc: '2.0', error: { code: PARSE, message: 'JSON inválido.' } }); return; }
    // The version 2025-03-26 allows several messages in one line, and then they are answered in one.
    if (Array.isArray(message)) {
      if (!message.length) { send({ jsonrpc: '2.0', error: { code: INVALID, message: 'La lista de mensajes está vacía.' } }); return; }
      const replies = (await Promise.all(message.map(take))).filter(Boolean); if (replies.length) send(replies); return;
    }
    const reply = await take(message); if (reply) send(reply);
  }
  return { receive, /** Stops whatever is still running. */ close() { for (const control of running.values()) control.abort(); }, get busy() { return running.size; } };
}

module.exports = { createProtocol, MODERN, LEGACY };
