export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function withApi(handler) {
  return async (req, res) => {
    try {
      const result = await handler(req, res);
      if (result !== undefined && !res.writableEnded) {
        sendJson(res, 200, result);
      }
    } catch (error) {
      const status = Number(error.status) || 500;
      if (status >= 500) {
        console.error('[queuesense-api]', error);
      }
      const message =
        error instanceof ApiError
          ? error.message
          : status >= 500
            ? 'Something went wrong on our side. Please try again.'
            : error.message || 'Request failed.';
      if (!res.writableEnded) sendJson(res, status, { error: message });
    }
  };
}

export function requireMethod(req, method) {
  if (req.method !== method) {
    throw new ApiError(405, `Method not allowed. Use ${method}.`);
  }
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      throw new ApiError(400, 'Invalid JSON body.');
    }
  }

  return new Promise((resolve, reject) => {
    let raw = '';
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      raw += chunk;
      if (raw.length > 100_000) {
        settled = true;
        reject(new ApiError(413, 'Request body is too large.'));
      }
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new ApiError(400, 'Invalid JSON body.'));
      }
    });

    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}