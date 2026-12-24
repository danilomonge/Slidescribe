// The text people see on the page uses ordinary punctuation, not middle dots
// as separators.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const files = ['index.html', ...readdirSync(root + 'assets/scripts').filter(name => name.endsWith('.js')).map(name => `assets/scripts/${name}`)];

test('no middle dots in the page or the text the scripts write', () => {
  for (const file of files) {
    const text = readFileSync(root + file, 'utf8');
    for (const [index, line] of text.split('\n').entries()) {
      assert.doesNotMatch(line, /[\u00b7\u2027\u2219\u22c5]|&middot;|&#183;|&#xb7;/i, `${file}:${index + 1} uses a middle dot`);
    }
  }
});
