import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
const basePrefix = '/portfolio';

if (!fs.existsSync(distDir)) {
  console.error('Error: dist/ directory does not exist. Run astro build first.');
  process.exit(1);
}

/** Recursively collect all .html files under dir */
function getHtmlFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...getHtmlFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      results.push(fullPath);
    }
  }
  return results;
}

/** Check whether an internal URL resolves to a file or index.html in dist/ */
function resolvesInDist(rawUrl) {
  const cleanUrl = rawUrl.split('#')[0].split('?')[0].trim();
  if (!cleanUrl) return true;

  let relPath = decodeURIComponent(cleanUrl);
  if (relPath === basePrefix || relPath === `${basePrefix}/`) {
    relPath = '/';
  } else if (relPath.startsWith(`${basePrefix}/`)) {
    relPath = relPath.slice(basePrefix.length);
  } else if (!relPath.startsWith('/')) {
    return true;
  }

  const trimmed = relPath.replace(/^\/+/, '');
  if (!trimmed) {
    return fs.existsSync(path.join(distDir, 'index.html'));
  }

  const directPath = path.join(distDir, trimmed);
  if (fs.existsSync(directPath) && fs.statSync(directPath).isFile()) {
    return true;
  }

  const indexPath = path.join(distDir, trimmed, 'index.html');
  return fs.existsSync(indexPath) && fs.statSync(indexPath).isFile();
}

const htmlFiles = getHtmlFiles(distDir);
const attrRegex = /\b(?:href|src)=["']([^"']+)["']/gi;
const broken = [];

for (const file of htmlFiles) {
  const html = fs.readFileSync(file, 'utf8');
  const pageRel = path.relative(distDir, file);
  let match;

  while ((match = attrRegex.exec(html)) !== null) {
    const url = match[1];
    if (
      !url ||
      url.startsWith('#') ||
      url.startsWith('http://') ||
      url.startsWith('https://') ||
      url.startsWith('//') ||
      url.startsWith('mailto:') ||
      url.startsWith('tel:') ||
      url.startsWith('data:') ||
      url.startsWith('javascript:')
    ) {
      continue;
    }

    if (!resolvesInDist(url)) {
      broken.push({ page: pageRel, url });
    }
  }
}

if (broken.length > 0) {
  console.error(`Found ${broken.length} broken internal link(s) or missing asset(s):`);
  for (const item of broken) {
    console.error(`  - [${item.page}] -> ${item.url}`);
  }
  process.exit(1);
}

console.log(`Checked ${htmlFiles.length} HTML pages in dist/: 0 broken internal links or missing assets.`);
