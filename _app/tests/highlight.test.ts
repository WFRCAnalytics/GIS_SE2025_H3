import assert from 'node:assert/strict';
import { test } from 'node:test';
import { highlight, type CodeLanguage } from '../src/lib/highlight.ts';

const plain = (html: string) =>
  html.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
/** Every colored piece as `scope:text`. */
const pieces = (code: string, language: CodeLanguage) =>
  [...highlight(code, language).matchAll(/<span class="hljs-([\w ]+)">([^<]*)<\/span>/g)].map(([, scope, text]) => `${scope.split(' ')[0]}:${plain(text)}`);
const has = (code: string, language: CodeLanguage, ...wanted: string[]) => {
  const found = pieces(code, language);
  for (const w of wanted) assert.ok(found.includes(w), `${w} not in ${found.join('  ')}`);
};

test('R colors calls, packages, pipes, arguments and constants', () => {
  has('x <- sf::read_sf(path, layer = "a") |> filter(n >= 2L) # note', 'r',
    'operator:<-', 'type:sf', 'title:read_sf', 'attr:layer', 'operator:|>', 'title:filter', 'number:2L', 'comment:# note');
  has('if (is.na(x)) RING_WEIGHTS[1] else NULL', 'r', 'keyword:if', 'title:is.na', 'constant:RING_WEIGHTS', 'keyword:else', 'literal:NULL');
});
test('DuckDB colors keywords in either case, functions, casts and strings', () => {
  has("select h3_grid_disk(id, 3)::VARCHAR FROM 'a.parquet' -- note", 'sql',
    'keyword:select', 'title:h3_grid_disk', 'number:3', 'operator:::', 'type:VARCHAR', 'keyword:FROM', "string:'a.parquet'", 'comment:-- note');
});
test('coloring never changes the code itself', () => {
  for (const [code, language] of [['a <- b & "<i>"', 'r'], ["SELECT '<b>' WHERE a < b && c", 'sql']] as const) {
    const text = plain(highlight(code, language).replace(/<[^>]+>/g, ''));
    assert.equal(text, code);
  }
});
