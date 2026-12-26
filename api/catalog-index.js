export function createCatalogIndexHandler({ fetchImpl = fetch, getBaseUrl = () => process.env.CATALOG_PUBLIC_BASE_URL } = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      res.end();
      return;
    }
    const baseUrl = getBaseUrl()?.replace(/\/$/, '');
    if (!baseUrl) {
      sendJson(res, 404, { error: 'Catalog storage is not configured' });
      return;
    }
    try {
      const upstream = await fetchImpl(`${baseUrl}/index.json`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!upstream.ok) {
        sendJson(res, upstream.status === 404 ? 404 : 502, { error: 'Catalog index is unavailable' });
        return;
      }
      const body = await upstream.text();
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(req.method === 'HEAD' ? '' : body);
    } catch (error) {
      console.error('Catalog index proxy failed', error);
      sendJson(res, 502, { error: 'Catalog index is unavailable' });
    }
  };
}

function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(value));
}

export default createCatalogIndexHandler();
