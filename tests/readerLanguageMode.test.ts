import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_READER_LANGUAGE_MODE,
  parseReaderLanguageMode,
  resolveReaderLines,
} from '../src/client/utils/readerLanguageMode';

const pair = { lang1: 'La lune brille.', lang2: '月が輝いている。' };

test('unknown stored values fall back to the learning language', () => {
  assert.equal(DEFAULT_READER_LANGUAGE_MODE, 'lang2');
  assert.equal(parseReaderLanguageMode(null), 'lang2');
  assert.equal(parseReaderLanguageMode('nope'), 'lang2');
  assert.equal(parseReaderLanguageMode('both'), 'both');
  assert.equal(parseReaderLanguageMode('lang1'), 'lang1');
});

test('both mode shows both languages at once', () => {
  assert.deepEqual(resolveReaderLines(pair, 'both', false), {
    primary: pair.lang2,
    secondary: pair.lang1,
  });
});

test('lang2 mode hides the native line until revealed', () => {
  assert.deepEqual(resolveReaderLines(pair, 'lang2', false), {
    primary: pair.lang2,
    secondary: '',
  });
  assert.deepEqual(resolveReaderLines(pair, 'lang2', true), {
    primary: pair.lang2,
    secondary: pair.lang1,
  });
});

test('lang1 mode shows the native line and reveals the learning line', () => {
  assert.deepEqual(resolveReaderLines(pair, 'lang1', false), {
    primary: pair.lang1,
    secondary: '',
  });
  assert.deepEqual(resolveReaderLines(pair, 'lang1', true), {
    primary: pair.lang1,
    secondary: pair.lang2,
  });
});

test('empty selected text falls back to the other language without duplicating it', () => {
  assert.deepEqual(resolveReaderLines({ lang1: 'Only native', lang2: '' }, 'lang2', false), {
    primary: 'Only native',
    secondary: '',
  });
  assert.deepEqual(resolveReaderLines({ lang1: '', lang2: 'Only learning' }, 'lang1', true), {
    primary: 'Only learning',
    secondary: '',
  });
});

test('identical or blank languages never render a duplicate line', () => {
  assert.deepEqual(resolveReaderLines({ lang1: 'Same', lang2: 'Same' }, 'both', true), {
    primary: 'Same',
    secondary: '',
  });
  assert.deepEqual(resolveReaderLines({ lang1: '   ', lang2: '' }, 'both', true), {
    primary: '',
    secondary: '',
  });
});
