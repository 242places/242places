import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Former repository path, built in parts so this file does not match itself. */
export const FORMER_REPOSITORY = ['Osiris-Balonga', '242places'].join('/');

/**
 * Tracked files allowed to keep the former path, such as historical release notes.
 * Add a file here only with a review comment explaining why.
 */
export const ALLOWLIST = new Set([]);

/** Return `path:line` for every line that names the former repository outside the allowlist. */
export function findFormerReferences(files, allowlist = ALLOWLIST) {
  const needle = FORMER_REPOSITORY.toLowerCase();
  const found = [];
  for (const { path, text } of files) {
    if (allowlist.has(path)) continue;
    text.split(/\r?\n/).forEach((line, index) => {
      if (line.toLowerCase().includes(needle)) found.push(`${path}:${index + 1}`);
    });
  }
  return found;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const files = paths.flatMap(path => {
    let bytes;
    try { bytes = readFileSync(path); } catch { return []; }
    return bytes.includes(0) ? [] : [{ path, text: bytes.toString('utf8') }];
  });
  const found = findFormerReferences(files);
  if (found.length) {
    console.error(`Use 242places/242places instead of ${FORMER_REPOSITORY}:\n${found.join('\n')}`);
    process.exit(1);
  }
  console.log(`Repository references checked: ${files.length} tracked files`);
}
