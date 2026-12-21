'use strict';
const fs = require('node:fs');
const path = require('node:path');

const HOST = 'acfun233333-boop.github.io';
const KEY = 'f4c8a9e2b7d14036958e2a1c6f3b0d94';
const BASE = `https://${HOST}/roblox-the-forge-calc`;

function extractSitemapUrls(xml) {
  const urls = [];
  for (const m of String(xml || '').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const u = m[1].trim();
    if (u) urls.push(u);
  }
  return urls;
}

function buildPayload(sitemapPath = path.join(__dirname, '..', 'sitemap.xml')) {
  return {
    host: HOST,
    key: KEY,
    keyLocation: `${BASE}/${KEY}.txt`,
    urlList: extractSitemapUrls(fs.readFileSync(sitemapPath, 'utf8'))
  };
}

if (require.main === module) {
  fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(buildPayload())
  }).then((r) => console.log('roblox-the-forge-calc IndexNow HTTP', r.status));
}

module.exports = { HOST, KEY, extractSitemapUrls, buildPayload };
