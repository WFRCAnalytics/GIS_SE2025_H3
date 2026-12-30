// Colors the code samples. Python and shell use highlight.js's own grammars. Its R
// and SQL grammars leave function calls, pipes, named arguments and DuckDB's casts
// plain, so those two are written here.

import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import python from 'highlight.js/lib/languages/python';
import type { HLJSApi, Language, Mode } from 'highlight.js';

const r = (h: HLJSApi): Language => {
  const reserved = 'if|else|for|while|repeat|function|in|next|break|return';
  const operator: Mode = { scope: 'operator', match: /<<?-|->>?|\|>|%[^%\s]*%|:=|\\(?=\()|~|[=!<>]=|[-+*/^<>=!&|]+/ };
  return {
    name: 'R',
    keywords: {
      $pattern: /[A-Za-z.][\w.]*/,
      keyword: reserved.split('|'),
      literal: ['TRUE', 'FALSE', 'NULL', 'NA', 'NA_character_', 'NA_integer_', 'NA_real_', 'Inf', 'NaN'],
    },
    contains: [
      h.HASH_COMMENT_MODE,
      { scope: 'string', begin: /"/, end: /"/, contains: [h.BACKSLASH_ESCAPE] },
      { scope: 'string', begin: /'/, end: /'/, contains: [h.BACKSLASH_ESCAPE] },
      { scope: 'variable', match: /`[^`]+`/ },
      // The package in sf::st_read
      { scope: 'type', match: /[A-Za-z][\w.]*(?=:::?)/ },
      { scope: 'title.function', match: new RegExp(`(?!(?:${reserved})\\b)[A-Za-z.][\\w.]*(?=\\()`) },
      // A named argument, as in layer = "hexagons"
      { scope: 'attr', match: /[A-Za-z.][\w.]*(?=\s*=(?!=))/ },
      { scope: 'constant', match: /\b(?!(?:TRUE|FALSE|NULL)\b)[A-Z][A-Z\d_]+[A-Z\d]\b(?![.(])/ },
      { scope: 'number', match: /(?<![\w.])(?:0x[\da-fA-F]+|\d+(?:\.\d*)?(?:[eE][-+]?\d+)?|\.\d+)L?/ },
      // Whole names, so that a number or keyword inside one is left alone
      { match: /[A-Za-z.][\w.]*(?=\$)/ },
      operator,
    ],
  };
};

const sql = (h: HLJSApi): Language => {
  const words =
    'add all and any as asc between by case copy create cross desc describe distinct drop else end except exclude exists filter first from full group having if ilike in inner insert install intersect into is join last lateral left like limit load macro nulls offset on or order outer over partition pivot qualify replace returning right rows select set summarize table temp then to union unpivot update using values view when where window with within';
  const types = 'bigint blob boolean date decimal double float geometry hugeint integer int json real smallint text time timestamp tinyint ubigint uinteger uuid varchar';
  return {
    name: 'DuckDB SQL',
    case_insensitive: true,
    keywords: { $pattern: /[a-z_]\w*/, keyword: words.split(' '), literal: ['true', 'false', 'null'], type: types.split(' ') },
    contains: [
      h.COMMENT('--', '$'),
      h.C_BLOCK_COMMENT_MODE,
      { scope: 'string', begin: /'/, end: /'/, contains: [{ match: /''/ }] },
      { scope: 'variable', match: /"[^"]+"/ },
      { scope: 'title.function', match: new RegExp(`\\b(?!(?:${words.replaceAll(' ', '|')})\\b)[a-z_]\\w*(?=\\()`) },
      { scope: 'number', match: /(?<![\w.])\d+(?:\.\d+)?(?:e[-+]?\d+)?/ },
      { scope: 'operator', match: /::|->>?|\|\||:=|<>|[<>!=]=|[-+*/%<>=]/ },
    ],
  };
};

const LANGUAGES = { bash, python, r, sql };
export type CodeLanguage = keyof typeof LANGUAGES;
for (const [name, language] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, language);

/** Returns HTML. highlight.js escapes the code itself. */
export const highlight = (code: string, language: CodeLanguage) => hljs.highlight(code, { language }).value;
