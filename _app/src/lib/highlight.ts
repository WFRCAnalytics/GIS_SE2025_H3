// Colors the code samples. Only the languages shown are loaded.

import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import python from 'highlight.js/lib/languages/python';
import r from 'highlight.js/lib/languages/r';
import sql from 'highlight.js/lib/languages/sql';

const LANGUAGES = { bash, python, r, sql };
export type CodeLanguage = keyof typeof LANGUAGES;
for (const [name, language] of Object.entries(LANGUAGES)) hljs.registerLanguage(name, language);

/** Returns HTML. highlight.js escapes the code itself. */
export const highlight = (code: string, language: CodeLanguage) => hljs.highlight(code, { language }).value;
