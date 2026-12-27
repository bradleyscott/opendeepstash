export const CATALOG_VERSION = 1;
export const LESSON_SCHEMA_VERSION = 1;
export const LICENSE_LANES = new Set(['main', 'noncommercial', 'embed']);
export const LESSON_FORMATS = new Set(['cards', 'video', 'animation', 'interactive']);
export const ALLOWED_EMBED_HOSTS = new Set(['phet.colorado.edu', 'www.youtube-nocookie.com', 'www.youtube.com']);

export function validateLesson(lesson) {
  const errors = [];

  if (!lesson || typeof lesson !== 'object' || Array.isArray(lesson)) {
    return ['lesson must be an object'];
  }

  requireText(lesson.id, 'id', errors);
  if (lesson.id && !/^[a-z0-9][a-z0-9-]*$/.test(lesson.id)) {
    errors.push('id must contain only lowercase letters, numbers, and hyphens');
  }
  if (lesson.schemaVersion !== LESSON_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${LESSON_SCHEMA_VERSION}`);
  }
  requireText(lesson.contentVersion, 'contentVersion', errors);
  requireText(lesson.title, 'title', errors);
  if (!Array.isArray(lesson.topics) || lesson.topics.length === 0) {
    errors.push('topics must be a non-empty array');
  } else {
    lesson.topics.forEach((topic, index) => requireText(topic, `topics[${index}]`, errors));
  }
  if (!LESSON_FORMATS.has(lesson.format)) errors.push(`format must be one of ${[...LESSON_FORMATS].join(', ')}`);
  if (!LICENSE_LANES.has(lesson.licenseLane)) errors.push(`licenseLane must be one of ${[...LICENSE_LANES].join(', ')}`);
  if (!Number.isFinite(lesson.durationMinutes) || lesson.durationMinutes <= 0) {
    errors.push('durationMinutes must be a positive number');
  }
  if (!Number.isFinite(lesson.quality) || lesson.quality < 0 || lesson.quality > 1) {
    errors.push('quality must be between 0 and 1');
  }

  validateSource(lesson.source, errors);
  validateProvenance(lesson.provenance, errors);

  if (!Array.isArray(lesson.pages) || lesson.pages.length === 0) {
    errors.push('pages must be a non-empty array');
  } else {
    lesson.pages.forEach((page, index) => validatePage(page, index, errors));
  }

  return errors;
}

export function assertValidLesson(lesson) {
  const errors = validateLesson(lesson);
  if (errors.length) {
    throw new Error(`Invalid lesson ${lesson?.id || '(unknown)'}:\n- ${errors.join('\n- ')}`);
  }
  return lesson;
}

export function assertValidLessons(lessons) {
  if (!Array.isArray(lessons)) throw new Error('lessons must be an array');
  const ids = new Set();
  for (const lesson of lessons) {
    assertValidLesson(lesson);
    if (ids.has(lesson.id)) throw new Error(`Duplicate lesson id: ${lesson.id}`);
    ids.add(lesson.id);
  }
  return lessons;
}

function requireText(value, path, errors) {
  if (typeof value !== 'string' || !value.trim()) errors.push(`${path} must be a non-empty string`);
}

function validateSource(source, errors) {
  if (!source || typeof source !== 'object') {
    errors.push('source is required');
    return;
  }
  for (const field of ['label', 'url', 'license', 'licenseUrl', 'changes']) {
    requireText(source[field], `source.${field}`, errors);
  }
  for (const field of ['url', 'licenseUrl']) {
    if (source[field] && !/^https:\/\//.test(source[field])) errors.push(`source.${field} must use HTTPS`);
  }
}

function validateProvenance(provenance, errors) {
  if (!provenance || typeof provenance !== 'object') {
    errors.push('provenance is required');
    return;
  }
  for (const field of ['sourceId', 'sourceItemId', 'sourceRevision', 'retrievedAt', 'reviewStatus']) {
    requireText(provenance[field], `provenance.${field}`, errors);
  }
  if (provenance.autoAdapted !== true) errors.push('provenance.autoAdapted must be true');
  if (!Array.isArray(provenance.transformations) || provenance.transformations.length === 0) {
    errors.push('provenance.transformations must be a non-empty array');
  }
  if (provenance.retrievedAt && Number.isNaN(Date.parse(provenance.retrievedAt))) {
    errors.push('provenance.retrievedAt must be an ISO-compatible date');
  }
}

function validatePage(page, index, errors) {
  if (!page || typeof page !== 'object' || Array.isArray(page)) {
    errors.push(`pages[${index}] must be an object`);
    return;
  }
  requireText(page.kicker, `pages[${index}].kicker`, errors);
  const hasContent = (
    (Array.isArray(page.text) && page.text.length > 0) ||
    (typeof page.lead === 'string' && page.lead.trim().length > 0) ||
    page.quiz || page.recall || page.video || page.visual || page.simulation || page.dataTable || page.embed ||
    (Array.isArray(page.bullets) && page.bullets.length > 0)
  );
  if (!hasContent) errors.push(`pages[${index}] must contain lesson content`);
  if (page.text && (!Array.isArray(page.text) || page.text.some((paragraph) => typeof paragraph !== 'string'))) {
    errors.push(`pages[${index}].text must be an array of strings`);
  }
  if (page.dataTable) {
    if (!Array.isArray(page.dataTable.columns) || !Array.isArray(page.dataTable.rows)) {
      errors.push(`pages[${index}].dataTable must contain columns and rows arrays`);
    }
  }
  if (page.image) validateImageAsset(page.image, `pages[${index}].image`, errors);
  if (page.embed) validateEmbed(page.embed, `pages[${index}].embed`, errors);
}

function validateEmbed(embed, path, errors) {
  if (!embed || typeof embed !== 'object' || Array.isArray(embed)) {
    errors.push(`${path} must be an object`);
    return;
  }
  for (const field of ['provider', 'url', 'title']) requireText(embed[field], `${path}.${field}`, errors);
  if (embed.url) {
    try {
      const url = new URL(embed.url);
      if (url.protocol !== 'https:' || !ALLOWED_EMBED_HOSTS.has(url.hostname)) {
        errors.push(`${path}.url must be an HTTPS official embed from an allowlisted provider`);
      }
    } catch {
      errors.push(`${path}.url must be a valid HTTPS URL`);
    }
  }
  if (embed.externalUrl && !/^https:\/\//.test(embed.externalUrl)) errors.push(`${path}.externalUrl must use HTTPS`);
}

function validateImageAsset(image, path, errors) {
  if (!image || typeof image !== 'object' || Array.isArray(image)) {
    errors.push(`${path} must be an object`);
    return;
  }
  for (const field of ['url', 'pageUrl', 'alt', 'credit', 'license', 'licenseUrl']) {
    requireText(image[field], `${path}.${field}`, errors);
  }
  for (const field of ['url', 'pageUrl', 'licenseUrl']) {
    if (image[field] && !/^https:\/\//.test(image[field])) errors.push(`${path}.${field} must use HTTPS`);
  }
}
