// Tags and texts that are no UTF-8: Western European ones (Windows-1252) and Chinese ones (GB18030).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { facts } from '../core/scan.ts';
import { text } from '../core/formats/util.ts';

const west = (s: string) => Buffer.from(s, 'latin1');
const chunk = (id: string, body: Buffer) => {
  const n = Buffer.alloc(4);
  n.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from(id, 'latin1'), n, body, Buffer.alloc(body.length % 2)]);
};
const wav = (artist: Buffer) => {
  const body = Buffer.concat([Buffer.from('WAVE'), chunk('LIST', Buffer.concat([Buffer.from('INFO'), chunk('IART', artist)]))]);
  return chunk('RIFF', body);
};
const mp3 = (artist: Buffer) => {
  const b = Buffer.concat([Buffer.from([0]), artist]);
  const frame = Buffer.concat([Buffer.from('TPE1'), Buffer.from([0, 0, 0, b.length, 0, 0]), b]);
  return Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, 0, 0, 0, frame.length]), frame, Buffer.alloc(20)]);
};
const has = (b: Buffer, ext: string, name: string) => {
  const l = facts('audio', b, ext).facts;
  assert.ok(l.some((f) => f.value === name), `${name}: ${JSON.stringify(l)}`);
};

test('European names in tags are not taken for Chinese', () => {
  for (const s of ['Müller', 'Müller: schön', 'Jörg Müller & Søren', 'François Noël', 'Zoë', 'pää', 'SÄÄ', 'HÄÄT', '¡Él', '© 2024 José Núñez', '©Åse', 'Þór']) {
    assert.equal(text(west(s)), s);
    has(wav(west(s)), 'wav', s);
    has(mp3(west(s)), 'mp3', s);
  }
});

test('Chinese names in tags stay Chinese, one character too', () => {
  for (const [hex, s] of [['c4d0', '男'], ['d5c5ceb0', '张伟'], ['c0eeab68', '李玥'], ['41d7e9', 'A组'], ['87f88c57', '國學'], ['b0e6c8a8cbf9d3d020d5c5ceb0', '版权所有 张伟']]) {
    assert.equal(text(Buffer.from(hex, 'hex')), s);
    has(wav(Buffer.from(hex, 'hex')), 'wav', s);
    has(mp3(Buffer.from(hex, 'hex')), 'mp3', s);
  }
});

test('UTF-8 that was cut in the middle of a character stays readable', () => {
  for (const s of ['作者：张伟的音乐', 'Müller & Søren é', '音乐 🎵']) {
    const b = Buffer.from(s);
    for (let cut = 1; cut < 4; cut++) assert.ok(s.startsWith(text(b.subarray(0, b.length - cut))), `${s} − ${cut}: ${text(b.subarray(0, b.length - cut))}`);
  }
  // An accented letter at the very end is no cut character
  assert.equal(text(west('café')), 'café');
  assert.equal(text(west('né à Orléans, café')), 'né à Orléans, café');
});
