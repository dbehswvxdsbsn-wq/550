import type { IncomingMessage, ServerResponse } from 'node:http';
import serverCatalogSnapshot from '../src/data/serverCatalogSnapshot.json';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const deletedGiftIds = Array.isArray(serverCatalogSnapshot.deletedGiftIds)
    ? serverCatalogSnapshot.deletedGiftIds.map(String)
    : [];
  const deletedStoreIds = Array.isArray(serverCatalogSnapshot.deletedStoreIds)
    ? serverCatalogSnapshot.deletedStoreIds.map(String)
    : [];
  const deletedBackgroundIds = Array.isArray(serverCatalogSnapshot.deletedBackgroundIds)
    ? serverCatalogSnapshot.deletedBackgroundIds.map(String)
    : [];

  res.statusCode = 200;
  res.end(
    JSON.stringify({
      mode: 'serverless_snapshot',
      gifts: serverCatalogSnapshot.gifts || [],
      storeItems: serverCatalogSnapshot.storeItems || [],
      roomBackgrounds: serverCatalogSnapshot.roomBackgrounds || [],
      deletedGiftIds,
      deletedStoreIds,
      deletedBackgroundIds,
      updatedAt: serverCatalogSnapshot.updatedAt || Date.now(),
    })
  );
}
