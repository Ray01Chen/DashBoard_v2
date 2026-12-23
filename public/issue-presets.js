import { listOrder } from './list-order.js';
/** Stable issue IDs and localized text shared by configuration and events. */
export const issueIcons = ['alert', 'settings', 'clock', 'factory', 'target', 'info'];
export const issueImagePixels = 96;
const maxIssueImageBytes = 65536;

/** Only bounded, square PNG thumbnails are persisted in site configuration. */
export function validIssueImage(value) {
  if (typeof value !== 'string' || value.length > maxIssueImageBytes) return false;
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  try {
    const bytes = Uint8Array.from(atob(value.slice(22)), (char) => char.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    if (
      bytes.length < 57 ||
      [137, 80, 78, 71, 13, 10, 26, 10].some((byte, index) => bytes[index] !== byte) ||
      view.getUint32(8) !== 13 ||
      String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR' ||
      view.getUint32(16) !== issueImagePixels ||
      view.getUint32(20) !== issueImagePixels ||
      bytes[24] !== 8 ||
      ![2, 6].includes(bytes[25]) ||
      bytes[26] !== 0 ||
      bytes[27] !== 0 ||
      bytes[28] !== 0
    )
      return false;
    let position = 8,
      hasData = false;
    while (position + 12 <= bytes.length) {
      const length = view.getUint32(position);
      const kind = String.fromCharCode(...bytes.slice(position + 4, position + 8));
      if (position + length + 12 > bytes.length) return false;
      if (kind === 'IDAT' && length > 0) hasData = true;
      if (kind === 'IEND') return length === 0 && hasData && position + 12 === bytes.length;
      position += length + 12;
    }
  } catch {
    return false;
  }
  return false;
}

/** Decode and rasterize uploads; SVG and original file metadata are not stored. */
export async function prepareIssueImage(file) {
  if (
    !file ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 2 * 1024 * 1024 ||
    !file.size
  )
    throw new Error('errIssueImage');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    if (!bitmap.width || !bitmap.height || bitmap.width > 8192 || bitmap.height > 8192)
      throw new Error('errIssueImage');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = issueImagePixels;
    const drawing = canvas.getContext('2d');
    const scale = Math.min(issueImagePixels / bitmap.width, issueImagePixels / bitmap.height);
    const width = bitmap.width * scale,
      height = bitmap.height * scale;
    drawing.drawImage(
      bitmap,
      (issueImagePixels - width) / 2,
      (issueImagePixels - height) / 2,
      width,
      height,
    );
    const image = canvas.toDataURL('image/png');
    if (!validIssueImage(image)) throw new Error('errIssueImage');
    return image;
  } finally {
    bitmap?.close();
  }
}

export function issueIconMarkup(item, esc, icon = () => '') {
  const content = validIssueImage(item?.image)
    ? `<img src="${esc(item.image)}" alt="" width="24" height="24">`
    : icon(issueIcons.includes(item?.icon) ? item.icon : 'alert');
  return `<span class="issue-icon" aria-hidden="true">${content}</span>`;
}
export const defaultIssuePresets = [
  { id: 'equipment', label: 'Equipment downtime', active: true },
  { id: 'material', label: 'Material shortage', active: true },
  { id: 'quality', label: 'Quality issue', active: true },
];

const normalizePreset = (item) => ({
  id: String(item?.id || ''),
  // Preserve existing installations that stored three translated labels.
  label: String(item?.label ?? item?.labels?.en ?? item?.labels?.zh ?? item?.labels?.th ?? ''),
  labels: { ...(item?.labels || {}), en: String(item?.label ?? item?.labels?.en ?? '') },
  description: String(item?.description ?? item?.descriptions?.en ?? ''),
  descriptions: {
    ...(item?.descriptions || {}),
    en: String(item?.description ?? item?.descriptions?.en ?? ''),
  },
  icon: issueIcons.includes(item?.icon) ? item.icon : 'alert',
  ...(item?.image ? { image: item.image } : {}),
  active: item?.active !== false,
});

export const issuePresets = (config) =>
  (config?.issuePresets ?? defaultIssuePresets).map(normalizePreset);

export const issueLabel = (item, language = 'en') => {
  const value = normalizePreset(item);
  return value.labels[language]?.trim() || value.label;
};
export const issueDescription = (item, language = 'en') => {
  const value = normalizePreset(item);
  return value.descriptions[language]?.trim() || value.description;
};

export function validateIssuePresets(items) {
  return (
    Array.isArray(items) &&
    items.length <= 50 &&
    new Set(items.map((item) => item?.id)).size === items.length &&
    new Set(items.map((item) => item?.label?.trim().toLocaleLowerCase())).size ===
      items.length &&
    items.every(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        item.id.length > 0 &&
        item.id.length <= 80 &&
        typeof item.label === 'string' &&
        item.label.trim().length > 0 &&
        item.label.length <= 120 &&
        typeof item.active === 'boolean' &&
        (item.icon === undefined || issueIcons.includes(item.icon)) &&
        (item.image === undefined || validIssueImage(item.image)) &&
        (item.description === undefined ||
          (typeof item.description === 'string' && item.description.length <= 2000)) &&
        ['labels', 'descriptions'].every(
          (field) =>
            item[field] === undefined ||
            (item[field] &&
              typeof item[field] === 'object' &&
              !Array.isArray(item[field]) &&
              Object.entries(item[field]).every(
                ([locale, value]) =>
                  ['en', 'zh', 'th'].includes(locale) &&
                  typeof value === 'string' &&
                  value.length <= (field === 'labels' ? 120 : 2000),
              )),
        ),
    )
  );
}

const copy = {
  en: {
    title: 'Issue list',
    description:
      'Upload a PNG, JPG or WebP image (up to 2 MB), enter its name, then save settings.',
    add: 'Add issue',
    remove: 'Remove',
    label: 'Name',
    upload: 'Upload / replace image',
    icon: 'Image',
    noImage: 'No image uploaded',
  },
  zh: {
    title: '異常清單',
    description: '上傳 PNG、JPG 或 WebP 圖片（上限 2 MB），填寫名稱後儲存設定。',
    add: '新增異常',
    remove: '刪除',
    label: '名稱',
    upload: '上傳／更換圖片',
    icon: '圖片',
    noImage: '未上傳圖片',
  },
  th: {
    title: 'รายการปัญหา',
    description: 'อัปโหลด PNG, JPG หรือ WebP (ไม่เกิน 2 MB) ระบุชื่อ แล้วบันทึกการตั้งค่า',
    add: 'เพิ่มปัญหา',
    remove: 'ลบ',
    label: 'ชื่อ',
    upload: 'อัปโหลด / เปลี่ยนรูปภาพ',
    icon: 'รูปภาพ',
    noImage: 'ยังไม่ได้อัปโหลดรูปภาพ',
  },
};

export function issueSettingsMarkup({ draft, language, esc }) {
  const text = copy[language] || copy.en;
  return `<section class="panel issue-preset-settings"><div class="panel-heading"><div><h3>${esc(text.title)}</h3><p>${esc(text.description)}</p></div><button type="button" class="button" data-issue-action="add">${esc(text.add)}</button></div><div class="issue-preset-list">${listOrder(
    issuePresets(draft).map((item, index) => ({ item, index })),
  )
    .map(
      ({ item, index }) =>
        `<div class="issue-preset-row" data-issue-preset-index="${index}" data-issue-id="${esc(item.id)}"><div class="issue-master-fields"><div class="issue-image-field"><span>${esc(text.icon)}</span><div class="issue-image-controls"><span data-issue-preview>${validIssueImage(item.image) ? issueIconMarkup(item, esc) : `<span class="issue-image-placeholder" role="img" aria-label="${esc(text.noImage)}"></span>`}</span><label class="button issue-upload-button">${esc(text.upload)}<input type="file" accept="image/png,image/jpeg,image/webp" data-issue-upload="${index}" aria-label="${esc(text.upload)}"></label></div><p data-issue-image-message role="status"></p></div><label class="issue-preset-label">${esc(text.label)}<input maxlength="120" value="${esc(item.label)}" data-issue-label data-issue-index="${index}"></label></div><div class="issue-preset-actions"><button type="button" class="button" data-issue-action="remove" data-issue-index="${index}">${esc(text.remove)}</button></div></div>`,
    )
    .join('')}</div></section>`;
}
