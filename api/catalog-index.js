import { get } from '@vercel/blob';

const EMPTY_INDEX = {
  version: 1,
  generatedAt: null,
  lessonCount: 0,
  shardCount: 0,
  firstShard: null,
  shards: [],
};

export function createCatalogIndexHandler({
  getImpl = get,
  getPath = () => `${process.env.CATALOG_BLOB_PREFIX || 'catalog'}/index.json`,
} = {}) {
  return async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, HEAD');
      res.end();
      return;
    }
    try {
      const result = await getImpl(getPath(), { access: 'public', useCache: false });
      const body = result && result.statusCode === 200
        ? await new Response(result.stream).text()
        : JSON.stringify(EMPTY_INDEX);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(req.method === 'HEAD' ? '' : body);
    } catch (error) {
      console.error('Catalog index read failed', error);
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
