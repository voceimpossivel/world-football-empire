import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { download } from '../scripts/photos.ts';

interface Entry { name: string; birth: string; file: string; author: string; license: string; licenseUrl?: string; year: number; source: string; thumb: string }
const photos = JSON.parse(readFileSync(new URL('../src/app/photos.json', import.meta.url), 'utf8')) as Entry[];

test('cada foto tem autor, licença livre e origem, é de um atleta do arquivo, e ninguém era menor nela', () => {
  const squads = (file: string) => (JSON.parse(readFileSync(new URL(`../../backend/src/app/universe/${file}`, import.meta.url), 'utf8')) as { clubs: { players: { name: string; birth?: string; wikidata?: string }[] }[] }).clubs;
  const known = new Map(['real-2027.json', 'real-lower-2027.json', 'real-europe-squads.json'].flatMap(squads).flatMap((c) => c.players).map((p) => [`${p.name}|${p.birth}`, p.wikidata]));
  // Quem não tem o item da Wikidata no elenco o tem na carreira.
  const career = JSON.parse(readFileSync(new URL('../../backend/src/app/universe/real-careers.json', import.meta.url), 'utf8')) as { players: { name: string; birth: string; item?: string }[] };
  for (const p of career.players) { const k = `${p.name}|${p.birth}`; if (known.has(k) && !known.get(k)) known.set(k, p.item); }
  assert.equal(new Set(photos.map((p) => `${p.name}|${p.birth}`)).size, photos.length);
  for (const p of photos) {
    assert.equal(known.get(`${p.name}|${p.birth}`), p.file.split('.')[0], p.name);
    assert.match(p.file, /^Q\d+\.(jpe?g|png|webp)$/);
    assert.ok(p.author, p.name);
    assert.match(p.license, /^(CC0|Public domain|Attribution|CC BY(-SA)? \d\.\d( \w+)?)$/, p.name);
    if (p.license.startsWith('CC BY')) assert.match(p.licenseUrl ?? '', /^https?:\/\/creativecommons\.org\//, p.name);
    assert.ok(p.year - Number(p.birth.slice(0, 4)) >= 19, p.name);
    assert.ok(p.source.startsWith('https://commons.wikimedia.org/wiki/File:') && p.thumb.startsWith('https://upload.wikimedia.org/'), p.name);
  }
});

test('o download espera quando o Wikimedia pede, recusa o que não é imagem e retoma sem repetir', async () => {
  const dir = pathToFileURL(`${mkdtempSync(`${tmpdir()}/fotos-`)}/`);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]);
  const list = ['Q1.png', 'Q2.jpg', 'Q3.png'].map((file) => ({ file, thumb: `https://upload.wikimedia.org/${file}` }));
  const asked: string[] = [], waits: number[] = [];
  let limited = false, html = true;
  const get = (async (url: string) => {
    asked.push(url.split('/').at(-1)!);
    if (url.endsWith('Q1.png') && !limited) { limited = true; return new Response('', { status: 429, headers: { 'retry-after': '600' } }); }
    return new Response(url.endsWith('Q2.jpg') && html ? '<html>' : png);
  }) as typeof fetch;
  const run = () => download({ photos: list, dir, get, wait: async (ms) => { waits.push(ms); }, log: () => {} });
  assert.deepEqual(await run(), { ready: 2, failed: ['Q2.jpg'] });
  assert.ok(waits.includes(600_000));
  assert.deepEqual(readdirSync(dir).sort(), ['Q1.png', 'Q3.png']);
  asked.length = 0; html = false;
  assert.deepEqual(await run(), { ready: 3, failed: [] });
  assert.deepEqual(asked, ['Q2.jpg']);
  await assert.rejects(download({ photos: [{ file: '../x.png', thumb: 'https://upload.wikimedia.org/x' }], dir, get, log: () => {} }), /inválida/);
});

test('recorte do rosto: só de foto que existe, e dentro dela', () => {
  const boxes = JSON.parse(readFileSync(new URL('../src/app/face-boxes.json', import.meta.url), 'utf8')) as Record<string, number[]>;
  const files = new Set((photos as { file: string }[]).map((p) => p.file));
  for (const [file, [wide, left, top]] of Object.entries(boxes)) {
    assert.ok(files.has(file), file);
    assert.ok(wide! >= 1 && left! >= 0 && left! <= wide! - 1 + 0.002 && top! >= 0, file);
  }
});
