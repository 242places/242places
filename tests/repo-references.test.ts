import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMER_REPOSITORY, findFormerReferences } from '../scripts/check-repo-references.mjs';

test('repository reference check reports the former path with file and line, in any case', () => {
  const files = [
    { path: 'package.json', text: `{\n  "homepage": "https://github.com/${FORMER_REPOSITORY}#readme"\n}` },
    { path: 'site.tsx', text: `const github = "https://github.com/${FORMER_REPOSITORY.toUpperCase()}";` },
    { path: 'README.md', text: 'https://github.com/242places/242places' },
  ];
  assert.deepEqual(findFormerReferences(files, new Set()), ['package.json:2', 'site.tsx:1']);
});

test('repository reference check skips allowlisted files and other repositories of the same owner', () => {
  const files = [
    { path: 'CHANGELOG.md', text: `Moved from ${FORMER_REPOSITORY}.` },
    { path: 'reference/congo.json', text: 'https://github.com/Osiris-Balonga/georeference/blob/main/source.json' },
  ];
  assert.deepEqual(findFormerReferences(files, new Set(['CHANGELOG.md'])), []);
});
