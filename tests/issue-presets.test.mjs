import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import {
  defaultIssuePresets,
  issueLabel,
  issueDescription,
  issuePresets,
  validateIssuePresets,
  validIssueImage,
  issueSettingsMarkup,
  issueIconMarkup,
} from '../public/issue-presets.js';

export function issueImageFixture(width = 96, height = 96) {
  const chunk = (kind, data) => {
    const content = Buffer.concat([Buffer.from(kind), data]);
    let checksum = 0xffffffff;
    for (const byte of content) {
      checksum ^= byte;
      for (let i = 0; i < 8; i++) checksum = (checksum >>> 1) ^ (checksum & 1 ? 0xedb88320 : 0);
    }
    const length = Buffer.alloc(4),
      crc = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE((checksum ^ 0xffffffff) >>> 0);
    return Buffer.concat([length, content, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const pixels = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = y * (width * 4 + 1) + 1 + x * 4;
      pixels[at] = 0;
      pixels[at + 1] = 135;
      pixels[at + 2] = 220;
      pixels[at + 3] = 255;
    }
  return (
    'data:image/png;base64,' +
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(pixels)),
      chunk('IEND', Buffer.alloc(0)),
    ]).toString('base64')
  );
}

test('uploaded issue images are bounded square PNGs, persist normalization and render without arbitrary URLs', () => {
  const image = issueImageFixture();
  assert.equal(validIssueImage(image), true);
  const preset = { ...defaultIssuePresets[0], image };
  assert.equal(validateIssuePresets([preset]), true);
  assert.equal(issuePresets({ issuePresets: [preset] })[0].image, image);
  assert.match(issueIconMarkup(preset, String), /<img.*width="24" height="24"/);
  for (const invalid of [
    issueImageFixture(95, 96),
    'https://example.com/icon.png',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:image/png;base64,AAAA',
    image.slice(0, -24),
    image + 'AAAA',
    'data:image/png;base64,' + 'A'.repeat(65536),
  ]) {
    assert.equal(validIssueImage(invalid), false);
    assert.equal(validateIssuePresets([{ ...preset, image: invalid }]), false);
    assert.doesNotMatch(issueIconMarkup({ image: invalid }, String), /<img/);
  }
});

test('issue master offers only icon and name fields while preserving legacy text in stored data', () => {
  const markup = issueSettingsMarkup({
    draft: { issuePresets: defaultIssuePresets },
    language: 'zh',
    esc: String,
  });
  assert.match(markup, /data-issue-upload/);
  assert.match(markup, /data-issue-preview/);
  assert.match(markup, /data-issue-label/);
  assert.doesNotMatch(
    markup,
    /data-issue-locale|data-issue-enabled|textarea|<select|data-issue-field|reset-image|<svg/,
  );
  assert.match(markup, /issue-image-placeholder/);
});

test('issue quick text is a validated English list and migrates legacy labels', () => {
  assert.equal(validateIssuePresets(defaultIssuePresets), true);
  const items = structuredClone(defaultIssuePresets);
  items[0].label = '';
  assert.equal(validateIssuePresets(items), false);
  items[0].label = 'Equipment downtime';
  items.push({ ...items[0], id: 'duplicate-label' });
  assert.equal(validateIssuePresets(items), false);
  assert.equal(issueLabel(defaultIssuePresets[0]), 'Equipment downtime');
  assert.deepEqual(
    issuePresets({
      issuePresets: [
        {
          id: 'legacy',
          labels: { en: 'Legacy English', zh: '舊文字', th: 'ข้อความเดิม' },
          active: true,
          confirmed: true,
        },
      ],
    }),
    [
      {
        id: 'legacy',
        label: 'Legacy English',
        labels: { en: 'Legacy English', zh: '舊文字', th: 'ข้อความเดิม' },
        description: '',
        descriptions: { en: '' },
        icon: 'alert',
        active: true,
      },
    ],
  );
  const localized = issuePresets({
    issuePresets: [
      {
        id: 'x',
        label: 'English',
        labels: { zh: '中文' },
        description: 'English description',
        icon: 'clock',
        active: true,
      },
    ],
  })[0];
  assert.equal(issueLabel(localized, 'zh'), '中文');
  assert.equal(issueLabel(localized, 'th'), 'English');
  assert.equal(issueDescription(localized, 'th'), 'English description');
  assert.equal(validateIssuePresets([{ ...localized, icon: '<script>' }]), false);
});
