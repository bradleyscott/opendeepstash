import { lessons as demoLessons, topics as demoTopics } from './lessons.js';
import { CatalogClient } from './catalog-client.js';
import { buildNumberHook, isQuestionCard, suggestRelatedLessons } from './presentation.js';
import { applySignal, cleanProfile, describeScore, emptyProfile, rankLessons } from './recommender.js';

const PROFILE_KEY = 'openlearn.profile.v1';
const SAVED_KEY = 'openlearn.saved.v1';
const LOW_WATER_UNSEEN = 8;
const REFILL_COOLDOWN_MS = 5 * 60 * 1000;
const CATALOG_REFRESH_THROTTLE_MS = 15 * 1000;
const CATALOG_REFRESH_DELAYS_MS = [8000, 15000, 20000, 30000, 30000, 30000, 45000, 45000, 60000];
const feed = document.querySelector('#feed');
const template = document.querySelector('#lesson-template');
const toast = document.querySelector('#toast');
const dialogs = {
  tune: document.querySelector('#tune-dialog'),
  saved: document.querySelector('#saved-dialog'),
  profile: document.querySelector('#profile-dialog'),
  why: document.querySelector('#why-dialog'),
  reading: document.querySelector('#reading-dialog'),
};

let profile = loadProfile();
let saved = loadSaved();
let lessonCatalog = [...demoLessons];
let catalogClient = null;
let loadingMore = false;
let replenishRequestedAt = 0;
let lastCatalogRefreshAt = 0;
let replenishPollTimer = null;
let activeView = null;
let toastTimer;
const sessionSignals = new Set();

const visibilityObserver = new IntersectionObserver(handleVisibility, {
  root: feed,
  threshold: [0, 0.6],
});

function loadProfile() {
  try {
    return cleanProfile(JSON.parse(localStorage.getItem(PROFILE_KEY)));
  } catch {
    return emptyProfile();
  }
}

function loadSaved() {
  try {
    return new Set(JSON.parse(localStorage.getItem(SAVED_KEY)) || []);
  } catch {
    return new Set();
  }
}

function persistProfile() {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

function persistSaved() {
  localStorage.setItem(SAVED_KEY, JSON.stringify([...saved]));
  updateSavedCount();
}

function record(lesson, type, details = {}, oncePerSession = false) {
  const signalKey = `${lesson.id}:${type}`;
  if (oncePerSession && sessionSignals.has(signalKey)) return;
  sessionSignals.add(signalKey);
  profile = applySignal(profile, lesson, type, details);
  persistProfile();
}

function renderFeed() {
  visibilityObserver.disconnect();
  feed.replaceChildren();
  activeView = null;
  appendLessons(rankLessons(lessonCatalog, profile));
}

function appendLessons(rankedLessons) {
  for (const lesson of rankedLessons) {
    if (feed.querySelector(`[data-lesson-id="${lesson.id}"]`)) continue;
    const fragment = template.content.cloneNode(true);
    const article = fragment.querySelector('.lesson');
    article.dataset.lessonId = lesson.id;
    article.dataset.accent = lesson.accent;
    article.setAttribute('aria-label', lesson.title);
    fragment.querySelector('.topic-label').textContent = `${lesson.topics.join(' · ')} · ${lesson.format}`;
    fragment.querySelector('.duration-label').textContent = `${lesson.durationMinutes} min lesson`;
    fragment.querySelector('.lesson-title').textContent = lesson.title;

    const source = fragment.querySelector('.source-link');
    source.href = lesson.source.revisionUrl || lesson.source.url;
    source.textContent = `${lesson.source.label} ↗`;
    source.title = `Source: ${lesson.source.label}`;
    const license = fragment.querySelector('.license-link');
    license.href = lesson.source.licenseUrl;
    license.textContent = `${lesson.source.license} ↗`;
    fragment.querySelector('.change-note').textContent = lesson.source.changes;
    fragment.querySelector('.adaptation-badge').textContent = lesson.provenance?.autoAdapted
      ? 'Auto-adapted · not independently reviewed'
      : 'Demo lesson';

    const pages = fragment.querySelector('.pages');
    const progress = fragment.querySelector('.page-progress');
    lesson.pages.forEach((page, index) => {
      pages.append(renderPage(page, lesson, index));
      const dot = document.createElement('span');
      dot.classList.toggle('active', index === 0);
      progress.append(dot);
    });

    const previousButton = fragment.querySelector('.page-prev');
    const nextButton = fragment.querySelector('.page-next');
    const pageStatus = fragment.querySelector('.page-status');
    let currentPage = 0;
    let scrollFrame;

    const updatePageNavigation = (index) => {
      currentPage = Math.max(0, Math.min(lesson.pages.length - 1, index));
      [...pages.children].forEach((page, pageIndex) => {
        page.inert = pageIndex !== currentPage;
        page.setAttribute('aria-hidden', String(pageIndex !== currentPage));
        page.classList.toggle('is-current', pageIndex === currentPage);
      });
      [...progress.children].forEach((dot, dotIndex) => dot.classList.toggle('active', dotIndex === currentPage));
      previousButton.disabled = currentPage === 0;
      nextButton.disabled = currentPage === lesson.pages.length - 1;
      pageStatus.textContent = `${currentPage + 1} / ${lesson.pages.length}`;
      if (currentPage === lesson.pages.length - 1) record(lesson, 'complete', {}, true);
    };
    const goToPage = (index) => {
      const destination = Math.max(0, Math.min(lesson.pages.length - 1, index));
      pages.scrollTo({ left: destination * pages.clientWidth, behavior: 'smooth' });
      updatePageNavigation(destination);
    };

    enableMouseDragging(pages, () => currentPage, goToPage);
    pages.addEventListener('scroll', () => {
      if (scrollFrame || pages.classList.contains('dragging')) return;
      scrollFrame = requestAnimationFrame(() => {
        updatePageNavigation(Math.round(pages.scrollLeft / pages.clientWidth));
        scrollFrame = null;
      });
    });
    pages.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      goToPage(currentPage + (event.key === 'ArrowRight' ? 1 : -1));
    });
    previousButton.addEventListener('click', () => goToPage(currentPage - 1));
    nextButton.addEventListener('click', () => goToPage(currentPage + 1));
    updatePageNavigation(0);

    const saveButton = fragment.querySelector('.save-button');
    updateSaveButton(saveButton, lesson.id);
    saveButton.addEventListener('click', () => {
      if (saved.has(lesson.id)) {
        saved.delete(lesson.id);
        showToast('Removed from saved lessons');
      } else {
        saved.add(lesson.id);
        record(lesson, 'save');
        showToast('Saved · your topic profile also learned from this');
      }
      persistSaved();
      updateSaveButton(saveButton, lesson.id);
    });

    const likeButton = fragment.querySelector('.like-button');
    likeButton.setAttribute('aria-pressed', String(profile.events.some((event) => event.lessonId === lesson.id && event.type === 'like')));
    likeButton.addEventListener('click', () => {
      const pressed = likeButton.getAttribute('aria-pressed') !== 'true';
      likeButton.setAttribute('aria-pressed', String(pressed));
      if (pressed) {
        record(lesson, 'like');
        showToast('More lessons like this will rank higher');
      }
    });

    const dislikeButton = fragment.querySelector('.dislike-button');
    dislikeButton.addEventListener('click', () => {
      const pressed = dislikeButton.getAttribute('aria-pressed') !== 'true';
      dislikeButton.setAttribute('aria-pressed', String(pressed));
      if (pressed) {
        record(lesson, 'dislike');
        showToast('Less like this · open Tune feed to fine-tune');
      }
    });

    fragment.querySelector('.why-button').addEventListener('click', () => openWhy(lesson));
    fragment.querySelector('.continuous-button').addEventListener('click', () => openReading(lesson));
    feed.append(fragment);
    visibilityObserver.observe(article);
  }
  fillExploreChips();
  updateSavedCount();
}

function enableMouseDragging(pages, getCurrentPage, goToPage) {
  let drag = null;

  pages.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    if (event.target.closest('button, input, select, textarea, a, video, [data-no-drag]')) return;
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startScroll: pages.scrollLeft,
      startPage: getCurrentPage(),
      active: false,
    };
  });

  pages.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    const deltaY = event.clientY - drag.startY;
    if (!drag.active && Math.abs(deltaX) > 6 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
      drag.active = true;
      pages.classList.add('dragging');
      pages.setPointerCapture(event.pointerId);
    }
    if (drag.active) {
      event.preventDefault();
      pages.scrollLeft = drag.startScroll - deltaX;
    }
  });

  const finish = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.active) {
      const distance = pages.scrollLeft - drag.startScroll;
      const nearest = Math.round(pages.scrollLeft / pages.clientWidth);
      const destination = Math.abs(distance) > pages.clientWidth * 0.12
        ? drag.startPage + (distance > 0 ? 1 : -1)
        : nearest;
      pages.classList.remove('dragging');
      goToPage(destination);
    }
    drag = null;
  };
  pages.addEventListener('pointerup', finish);
  pages.addEventListener('pointercancel', finish);
  pages.addEventListener('dragstart', (event) => event.preventDefault());
}

function renderPage(page, lesson, index) {
  const section = document.createElement('section');
  const ideaCount = ideaCountFor(lesson);
  const isIdeaCard = Boolean(page.lead) && !page.recall && !page.quiz;
  const questionCard = isIdeaCard && isQuestionCard(page);
  const numberHook = isIdeaCard && !questionCard ? buildNumberHook(page, lesson, index) : null;
  const classes = ['page'];
  if (page.image) classes.push('page-image-card');
  if (page.recall) classes.push('page-recall');
  if (questionCard) classes.push('page-question-card');
  if (numberHook?.kind === 'guess') classes.push('page-guess-card');
  if (numberHook?.kind === 'stat') classes.push('page-stat-card');
  section.className = classes.join(' ');
  section.setAttribute('aria-label', `Page ${index + 1} of ${lesson.pages.length}`);

  if (isIdeaCard && !page.image) {
    const motif = document.createElement('div');
    motif.className = 'page-motif';
    motif.setAttribute('aria-hidden', 'true');
    motif.innerHTML = topicMotif(lesson.topics?.[0]);
    section.append(motif);
  }

  const body = document.createElement('div');
  body.className = page.image ? 'page-body has-image' : 'page-body';
  if (page.image) body.append(renderLessonImage(page.image));

  const kicker = document.createElement('p');
  kicker.className = 'page-kicker';
  kicker.textContent = displayKicker(page, index, lesson, ideaCount);
  body.append(kicker);

  if (page.title) {
    const title = document.createElement('h3');
    if (page.title.length > 30) title.className = 'long-title';
    title.textContent = page.title;
    body.append(title);
  }

  const paragraphs = page.text || [];
  const detail = page.lead && paragraphs.length ? renderDetail(paragraphs) : null;
  if (numberHook?.kind === 'stat') body.append(renderStatCallout(numberHook.number));

  if (questionCard) appendQuestionReveal(body, page, detail, section);
  else if (numberHook?.kind === 'guess') appendGuessContent(body, page, numberHook, detail, section);
  else {
    if (page.lead) body.append(renderLead(page.lead));
    if (detail) body.append(detail);
    else if (!page.lead) {
      for (const paragraph of paragraphs) {
        const text = document.createElement('p');
        text.textContent = paragraph;
        body.append(text);
      }
    }
  }

  if (page.bullets) {
    const list = document.createElement('ul');
    for (const item of page.bullets) {
      const li = document.createElement('li');
      li.textContent = item;
      list.append(li);
    }
    body.append(list);
  }
  if (page.visual) body.append(renderVisual(page.visual));
  if (page.video) body.append(renderVideo(page.video));
  if (page.simulation === 'compound') body.append(renderCompoundSimulation());
  if (page.dataTable) body.append(renderDataTable(page.dataTable));
  if (page.quiz) body.append(renderQuiz(page.quiz, lesson));
  if (page.recall) body.append(renderRecall(page.recall, lesson));

  section.append(body);
  if (index < lesson.pages.length - 1) {
    const hint = document.createElement('span');
    hint.className = 'page-hint';
    const nextPage = lesson.pages[index + 1];
    const label = nextPage?.recall ? 'Swipe to test yourself' : 'Swipe for the next idea';
    hint.innerHTML = `${label} <b aria-hidden="true">→</b>`;
    section.append(hint);
  }
  return section;
}

function renderLead(text, extraClass = '') {
  const lead = document.createElement('p');
  lead.className = `page-lead${extraClass ? ` ${extraClass}` : ''}`;
  lead.textContent = text;
  return lead;
}

function renderDetail(paragraphs) {
  const detail = document.createElement('div');
  detail.className = 'page-detail';
  const label = document.createElement('p');
  label.className = 'page-detail-label';
  label.textContent = 'Supporting detail';
  detail.append(label);
  for (const paragraph of paragraphs) {
    const text = document.createElement('p');
    text.textContent = paragraph;
    detail.append(text);
  }
  return detail;
}

function appendQuestionReveal(body, page, detail, section) {
  const cue = document.createElement('p');
  cue.className = 'question-cue';
  cue.textContent = 'Think for a second, then reveal the answer.';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'secondary-button question-reveal';
  toggle.textContent = 'Reveal answer';
  toggle.setAttribute('aria-expanded', 'false');
  const answer = document.createElement('div');
  answer.className = 'question-answer';
  answer.hidden = true;
  answer.append(renderLead(page.lead));
  if (detail) answer.append(detail);
  toggle.addEventListener('click', () => {
    const show = answer.hidden;
    answer.hidden = !show;
    toggle.textContent = show ? 'Hide answer' : 'Reveal answer';
    toggle.setAttribute('aria-expanded', String(show));
    section.classList.toggle('answer-revealed', show);
  });
  body.append(cue, toggle, answer);
}

function appendGuessContent(body, page, hook, detail, section) {
  const cue = document.createElement('p');
  cue.className = 'guess-cue';
  cue.textContent = 'Guess the number';
  const lead = renderLead(hook.maskedLead, 'guess-lead');
  const options = document.createElement('div');
  options.className = 'guess-options';
  if (detail) detail.hidden = true;
  let answered = false;
  hook.options.forEach((option, optionIndex) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'guess-option';
    button.textContent = option;
    button.addEventListener('click', () => {
      if (answered) return;
      answered = true;
      [...options.children].forEach((item) => { item.disabled = true; });
      const correct = optionIndex === hook.correctIndex;
      button.classList.add(correct ? 'correct' : 'incorrect');
      if (!correct && options.children[hook.correctIndex]) options.children[hook.correctIndex].classList.add('correct');
      lead.textContent = page.lead;
      lead.classList.add('answered');
      cue.textContent = correct ? 'Nailed it' : 'Answer';
      if (detail) detail.hidden = false;
      section.classList.add('guess-answered');
    });
    options.append(button);
  });
  body.append(cue, lead, options);
  if (detail) body.append(detail);
}

function renderStatCallout(number) {
  const callout = document.createElement('div');
  callout.className = 'stat-callout';
  const value = document.createElement('span');
  value.className = 'stat-number';
  value.textContent = number.number;
  callout.append(value);
  if (number.unit) {
    const unit = document.createElement('span');
    unit.className = 'stat-unit';
    unit.textContent = number.unit;
    callout.append(unit);
  }
  return callout;
}

function renderLessonImage(image) {
  const figure = document.createElement('figure');
  figure.className = 'page-image';
  const element = document.createElement('img');
  element.src = image.url;
  element.alt = image.alt || '';
  element.loading = 'lazy';
  element.decoding = 'async';
  element.title = 'Enlarge image';
  if (image.width && image.height) {
    element.width = image.width;
    element.height = image.height;
  }
  element.addEventListener('error', () => figure.remove());

  const zoomButton = document.createElement('button');
  zoomButton.type = 'button';
  zoomButton.className = 'page-image-button';
  zoomButton.setAttribute('aria-label', `Enlarge image${image.alt ? `: ${image.alt}` : ''}`);
  zoomButton.append(element);
  zoomButton.addEventListener('click', () => openImageDialog(image));

  const caption = document.createElement('figcaption');
  const creditWrap = document.createElement('span');
  creditWrap.className = 'page-image-credit';
  creditWrap.append('Image: ');
  const credit = document.createElement('a');
  credit.href = image.pageUrl;
  credit.target = '_blank';
  credit.rel = 'noopener noreferrer';
  credit.textContent = image.credit;
  credit.title = image.credit;
  creditWrap.append(credit);
  const licenseWrap = document.createElement('span');
  licenseWrap.className = 'page-image-license';
  const license = document.createElement('a');
  license.href = image.licenseUrl;
  license.target = '_blank';
  license.rel = 'noopener noreferrer';
  license.textContent = image.license;
  licenseWrap.append(license);
  caption.append(creditWrap, licenseWrap);

  figure.append(zoomButton, caption);
  return figure;
}

function openImageDialog(image) {
  let dialog = document.querySelector('#image-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'image-dialog';
    dialog.className = 'image-dialog';
    dialog.innerHTML = '<div class="image-dialog-inner"><button type="button" class="icon-button image-dialog-close" aria-label="Close image">×</button><img class="image-dialog-img" alt=""><p class="image-dialog-caption"></p></div>';
    document.body.append(dialog);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    dialog.querySelector('.image-dialog-close').addEventListener('click', () => dialog.close());
  }
  const img = dialog.querySelector('.image-dialog-img');
  img.src = image.url;
  img.alt = image.alt || '';
  const caption = dialog.querySelector('.image-dialog-caption');
  caption.replaceChildren();
  const credit = document.createElement('a');
  credit.href = image.pageUrl;
  credit.target = '_blank';
  credit.rel = 'noopener noreferrer';
  credit.textContent = image.credit;
  const license = document.createElement('a');
  license.href = image.licenseUrl;
  license.target = '_blank';
  license.rel = 'noopener noreferrer';
  license.textContent = image.license;
  caption.append('Image: ', credit, ' · ', license);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function ideaCountFor(lesson) {
  const leadCards = lesson.pages.filter((page) => page.lead && !page.recall).length;
  if (leadCards) return leadCards;
  return Math.max(1, lesson.pages.filter((page) => !page.recall).length);
}

function displayKicker(page, index, lesson, ideaCount) {
  if (page.recall) return page.kicker || 'Recall';
  if (page.lead) {
    if (index === 0 || !page.kicker || page.kicker === 'Start here') return 'Overview';
    if (/^Key idea \d+$/.test(page.kicker)) return `Idea ${index + 1} of ${ideaCount}`;
  }
  return page.kicker || '';
}

function topicMotif(topic) {
  const value = String(topic || '').toLowerCase();
  const key = Object.keys(TOPIC_MOTIFS).find((candidate) => value.includes(candidate)) || 'general knowledge';
  const icon = TOPIC_MOTIFS[key] || TOPIC_MOTIFS['general knowledge'];
  return `<svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>`;
}

const TOPIC_MOTIFS = {
  physics: '<circle cx="60" cy="60" r="6" fill="currentColor" stroke="none"/><ellipse cx="60" cy="60" rx="48" ry="18"/><ellipse cx="60" cy="60" rx="48" ry="18" transform="rotate(60 60 60)"/><ellipse cx="60" cy="60" rx="48" ry="18" transform="rotate(120 60 60)"/>',
  chemistry: '<circle cx="34" cy="40" r="10"/><circle cx="86" cy="44" r="10"/><circle cx="58" cy="84" r="11"/><path d="M43 44l14 32M76 50L66 74M44 40l32 4"/>',
  biology: '<path d="M60 104C32 88 24 52 58 20c32 34 26 68 2 84Z"/><path d="M60 104V42"/>',
  astronomy: '<circle cx="60" cy="62" r="24"/><ellipse cx="60" cy="64" rx="50" ry="14" transform="rotate(-22 60 64)"/><circle cx="98" cy="26" r="2.5" fill="currentColor" stroke="none"/><circle cx="20" cy="92" r="2.5" fill="currentColor" stroke="none"/>',
  psychology: '<path d="M76 102V86c16-10 24-24 24-42C100 22 82 10 60 10S20 22 20 44c0 18 8 32 24 42v16"/><path d="M44 58c6-8 26-8 32 0M48 70c4 4 20 4 24 0"/>',
  economics: '<path d="M22 96h76M30 96V64M52 96V46M74 96V30M94 96V54"/><path d="M28 42l28-16 20 8 20-18"/>',
  mathematics: '<text x="60" y="86" text-anchor="middle" font-family="Georgia, serif" font-size="92" fill="currentColor" stroke="none">∑</text>',
  'computer science': '<path d="M42 38L18 60l24 22M78 38l24 22-24 22M68 26L52 94"/>',
  history: '<path d="M24 42h72M34 42V92M52 42V92M68 42V92M86 42V92M22 92h76M60 16L24 42h72L60 16Z"/>',
  medicine: '<path d="M60 100S22 78 22 50c0-16 12-26 25-26 6 0 11 3 13 8 2-5 7-8 13-8 13 0 25 10 25 26 0 28-38 50-38 50Z"/><path d="M28 62h16l8-16 12 32 8-16h20"/>',
  engineering: '<circle cx="60" cy="60" r="18"/><path d="M60 12v18M60 90v18M12 60h18M90 60h18M26 26l13 13M81 81l13 13M94 26L81 39M39 81L26 94"/>',
  linguistics: '<path d="M22 28h76v52H58L38 98V80H22Z"/><path d="M40 46h40M40 60h26"/>',
  'earth science': '<path d="M18 88L46 40l18 28 12-16 26 36Z"/><circle cx="88" cy="28" r="10"/>',
  'general knowledge': '<path d="M60 16v88M16 60h88M29 29l62 62M91 29L29 91"/><circle cx="60" cy="60" r="10" fill="currentColor" stroke="none"/>',
};

function renderVisual(type) {
  const visual = document.createElement('div');
  visual.className = 'visual';
  visual.setAttribute('aria-hidden', 'true');
  const visuals = {
    memory: `<div class="review-timeline"><div class="review-stop"><span class="review-dot">1</span>Learn today</div><div class="review-stop"><span class="review-dot">2</span>Recall in 3 days</div><div class="review-stop"><span class="review-dot">3</span>Review next week</div></div>`,
    scatter: `<svg class="scatter-svg" viewBox="0 0 440 160" fill="none"><path d="M15 80H135" stroke="#e4ad4c" stroke-width="5"/><path class="scatter-ray" d="M135 80H220" stroke="#e4ad4c" stroke-width="5"/><circle cx="240" cy="80" r="18" fill="#d9eaf1" stroke="#357ca5" stroke-width="2"/><g stroke="#357ca5" stroke-width="3" stroke-linecap="round"><path class="scatter-ray" d="M259 67L332 23"/><path class="scatter-ray" d="M262 78L369 61"/><path class="scatter-ray" d="M260 93L345 130"/><path class="scatter-ray" d="M246 99L269 149"/></g><g fill="#357ca5"><circle class="scatter-particle" cx="325" cy="28" r="5"/><circle class="scatter-particle" cx="365" cy="61" r="5"/><circle class="scatter-particle" cx="339" cy="126" r="5"/><circle class="scatter-particle" cx="270" cy="142" r="5"/></g><path d="M280 105L399 142" stroke="#d68a72" stroke-width="3" stroke-dasharray="6 7"/><text x="14" y="63" fill="#69736e" font-size="12">sunlight</text><text x="306" y="18" fill="#357ca5" font-size="12">scattered blue</text></svg>`,
    orbit: `<div class="solar-system"><div class="orbit-ring one"></div><div class="orbit-ring two"></div><div class="sun"></div><div class="planet"></div><div class="planet two" style="transform: rotate(120deg) translateX(95px)"></div></div>`,
    immune: `<div class="immune-field"><div class="cell"></div><div class="cell"></div><div class="cell"></div></div>`,
    control: `<div class="control-visual"><div><strong>Up to you</strong>Judgment · effort · response</div><div><strong>Not fully up to you</strong>Outcomes · events · opinions</div></div>`,
    growth: `<div class="growth-chart"><div class="growth-bar" style="height:18%"></div><div class="growth-bar" style="height:26%"></div><div class="growth-bar" style="height:39%"></div><div class="growth-bar" style="height:58%"></div><div class="growth-bar" style="height:88%"></div></div>`,
  };
  visual.innerHTML = visuals[type] || '';
  return visual;
}

function renderVideo(video) {
  const wrapper = document.createElement('div');
  wrapper.className = 'video-wrap';
  const element = document.createElement('video');
  element.controls = true;
  element.playsInline = true;
  element.preload = 'none';
  element.poster = video.poster;
  element.src = video.src;
  element.setAttribute('aria-label', 'NASA video: Why is the sky blue?');
  const note = document.createElement('div');
  note.className = 'video-note';
  note.textContent = 'Streams from NASA only when played · captions available on the source page';
  element.addEventListener('error', () => {
    note.textContent = 'The video could not load. Open the source link below to watch it on NASA Space Place.';
  });
  wrapper.append(element, note);
  return wrapper;
}

function renderCompoundSimulation() {
  const wrapper = document.createElement('div');
  wrapper.className = 'simulation';
  wrapper.innerHTML = `
    <div class="sim-result"><div><span>Illustrative balance</span><strong id="compound-result">$3,870</strong></div><span>from $1,000</span></div>
    <div class="sim-controls">
      <label>Annual return <output id="rate-output">7%</output><input id="rate-input" type="range" min="1" max="12" value="7" aria-label="Annual return percentage"></label>
      <label>Years <output id="years-output">20</output><input id="years-input" type="range" min="1" max="40" value="20" aria-label="Number of years"></label>
    </div>
    <p class="sim-disclaimer">Education only, not financial advice. Returns in the real world are not steady or guaranteed.</p>`;
  const rate = wrapper.querySelector('#rate-input');
  const years = wrapper.querySelector('#years-input');
  const update = () => {
    const result = 1000 * (1 + Number(rate.value) / 100) ** Number(years.value);
    wrapper.querySelector('#compound-result').textContent = result.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
    wrapper.querySelector('#rate-output').textContent = `${rate.value}%`;
    wrapper.querySelector('#years-output').textContent = years.value;
  };
  rate.addEventListener('input', update);
  years.addEventListener('input', update);
  update();
  return wrapper;
}

function renderDataTable(data) {
  const wrapper = document.createElement('div');
  wrapper.className = 'data-table-wrap';
  const scroller = document.createElement('div');
  scroller.className = 'data-table-scroll';
  const table = document.createElement('table');
  const caption = document.createElement('caption');
  caption.textContent = data.caption;
  table.append(caption);
  const head = document.createElement('thead');
  const headerRow = document.createElement('tr');
  data.columns.forEach((column) => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = column;
    headerRow.append(th);
  });
  head.append(headerRow);
  const body = document.createElement('tbody');
  data.rows.forEach((row) => {
    const tr = document.createElement('tr');
    row.forEach((value) => {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    });
    body.append(tr);
  });
  table.append(head, body);
  scroller.append(table);
  wrapper.append(scroller);
  if (data.truncated) {
    const note = document.createElement('p');
    note.className = 'table-note';
    note.textContent = 'Showing the first 12 returned rows. Open the source for the full dataset.';
    wrapper.append(note);
  }
  return wrapper;
}

function renderRecall(recall, lesson) {
  const wrapper = document.createElement('div');
  wrapper.className = 'recall';
  const items = Array.isArray(recall.items)
    ? recall.items.filter((item) => typeof item?.prompt === 'string' && typeof item?.answer === 'string')
    : [];

  if (recall.prompt) {
    const prompt = document.createElement('p');
    prompt.className = 'recall-prompt';
    prompt.textContent = items.length ? 'Try these checks without looking back.' : recall.prompt;
    wrapper.append(prompt);
  }

  let excerpt = null;
  let totalChoices = 0;
  let answeredChoices = 0;
  let hasCloze = false;
  let clozeRevealed = true;

  if (items.length) {
    const list = document.createElement('ol');
    list.className = 'recall-list';
    for (const item of items) {
      const type = item.type === 'choice' ? 'choice' : 'cloze';
      const entry = document.createElement('li');
      entry.className = 'recall-item';
      if (type === 'choice' && Array.isArray(item.options) && item.options.length) {
        totalChoices += 1;
        const prompt = document.createElement('p');
        prompt.className = 'recall-cloze recall-choice-prompt';
        prompt.textContent = item.prompt;
        entry.append(prompt);
        if (item.context) {
          const context = document.createElement('blockquote');
          context.className = 'recall-quote';
          context.textContent = item.context;
          entry.append(context);
        }
        const options = document.createElement('div');
        options.className = item.kind === 'heading' ? 'recall-options heading-options' : 'recall-options';
        item.options.forEach((optionText, optionIndex) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'recall-option';
          button.textContent = optionText;
          button.addEventListener('click', () => {
            if (options.querySelector('button:disabled')) return;
            [...options.children].forEach((option) => { option.disabled = true; });
            const correct = optionIndex === item.correct;
            button.classList.add(correct ? 'correct' : 'incorrect');
            if (!correct && options.children[item.correct]) options.children[item.correct].classList.add('correct');
            answeredChoices += 1;
            updateResult();
          });
          options.append(button);
        });
        entry.append(options);
      } else {
        hasCloze = true;
        const text = document.createElement('p');
        text.className = 'recall-cloze';
        appendClozePrompt(text, item.prompt, item.answer, false);
        entry.append(text);
      }
      list.append(entry);
    }
    wrapper.append(list);
    clozeRevealed = !hasCloze;
  } else if (recall.revealText) {
    clozeRevealed = false;
    excerpt = document.createElement('blockquote');
    excerpt.className = 'recall-excerpt';
    excerpt.textContent = recall.revealText;
    excerpt.hidden = true;
    wrapper.append(excerpt);
  }

  const result = document.createElement('div');
  result.className = 'recall-result';
  result.hidden = true;
  const ratingLabel = document.createElement('p');
  ratingLabel.className = 'recall-rating-label';
  ratingLabel.textContent = 'How did that go?';
  const ratings = document.createElement('div');
  ratings.className = 'recall-ratings';

  const updateResult = () => {
    if (clozeRevealed && answeredChoices >= totalChoices) result.hidden = false;
  };

  const revealButton = document.createElement('button');
  revealButton.type = 'button';
  revealButton.className = 'secondary-button recall-reveal';
  revealButton.textContent = recall.answerLabel || 'Reveal answers';
  revealButton.addEventListener('click', () => {
    if (items.length) {
      wrapper.querySelectorAll('.cloze-blank').forEach((blank) => {
        blank.textContent = blank.dataset.answer;
        blank.classList.add('revealed');
        blank.removeAttribute('aria-label');
      });
    }
    if (excerpt) excerpt.hidden = false;
    clozeRevealed = true;
    revealButton.hidden = true;
    updateResult();
  });
  if (!hasCloze && items.length) revealButton.hidden = true;

  for (const rating of ['Again', 'Almost', 'Got it']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'recall-rating';
    button.textContent = rating;
    button.addEventListener('click', () => {
      record(lesson, 'recall_self', { rating: rating.toLowerCase().replace(' ', '_') }, true);
      [...ratings.children].forEach((option) => { option.disabled = true; });
      button.classList.add('selected');
      showToast(`Self-recall recorded: ${rating}`);
    });
    ratings.append(button);
  }

  const explore = document.createElement('div');
  explore.className = 'explore';
  explore.dataset.lessonId = lesson.id;
  explore.hidden = true;
  result.append(ratingLabel, ratings, explore);
  wrapper.append(revealButton, result);
  return wrapper;
}

function fillExploreChips() {
  for (const container of feed.querySelectorAll('.explore')) {
    const lesson = lessonCatalog.find((item) => item.id === container.dataset.lessonId);
    if (!lesson) continue;
    const related = suggestRelatedLessons(lesson, lessonCatalog, 3)
      .filter((target) => feed.querySelector(`[data-lesson-id="${CSS.escape(target.id)}"]`));
    container.replaceChildren();
    if (!related.length) {
      container.hidden = true;
      continue;
    }
    const label = document.createElement('p');
    label.className = 'explore-label';
    label.textContent = 'Keep exploring';
    const chips = document.createElement('div');
    chips.className = 'explore-chips';
    for (const target of related) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'explore-chip';
      chip.textContent = target.title;
      chip.title = `Go to ${target.title}`;
      chip.addEventListener('click', () => {
        const article = feed.querySelector(`[data-lesson-id="${CSS.escape(target.id)}"]`);
        if (!article) return;
        article.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        showToast(`Next curiosity: ${target.title}`);
      });
      chips.append(chip);
    }
    container.append(label, chips);
    container.hidden = false;
  }
}

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function appendClozePrompt(container, prompt, answer, reveal) {
  const parts = prompt.split('_____');
  parts.forEach((part, index) => {
    if (part) container.append(document.createTextNode(part));
    if (index < parts.length - 1) {
      const blank = document.createElement('span');
      blank.className = 'cloze-blank';
      blank.dataset.answer = answer;
      blank.textContent = reveal ? answer : '?';
      if (reveal) blank.classList.add('revealed');
      else blank.setAttribute('aria-label', 'Missing term');
      container.append(blank);
    }
  });
}

function renderQuiz(quiz, lesson) {
  const wrapper = document.createElement('div');
  wrapper.className = 'quiz';
  const title = document.createElement('h3');
  title.textContent = quiz.question;
  const options = document.createElement('div');
  options.className = 'quiz-options';
  const explanation = document.createElement('p');
  explanation.className = 'quiz-explanation';
  explanation.hidden = true;

  quiz.answers.forEach((answer, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quiz-option';
    button.textContent = answer;
    button.addEventListener('click', () => {
      const correct = index === quiz.correct;
      button.classList.add(correct ? 'correct' : 'incorrect');
      options.children[quiz.correct].classList.add('correct');
      [...options.children].forEach((option) => { option.disabled = true; });
      explanation.textContent = `${correct ? 'Correct. ' : 'Not quite. '}${quiz.explanation}`;
      explanation.hidden = false;
      record(lesson, correct ? 'quiz_correct' : 'complete', {}, true);
    });
    options.append(button);
  });
  wrapper.append(title, options, explanation);
  return wrapper;
}

function handleVisibility(entries) {
  for (const entry of entries) {
    const lesson = lessonCatalog.find((item) => item.id === entry.target.dataset.lessonId);
    if (!lesson) continue;
    if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
      if (activeView && activeView.lesson.id !== lesson.id) finishActiveView();
      activeView = { lesson, startedAt: performance.now() };
      maybeLoadMore(lesson);
    } else if (activeView?.lesson.id === lesson.id && !entry.isIntersecting) {
      finishActiveView();
      entry.target.querySelectorAll('video').forEach((video) => video.pause());
    }
  }
}

async function initializeCatalog() {
  catalogClient = new CatalogClient({
    seenIds: profile.events.map((event) => event.lessonId),
  });
  loadingMore = true;
  let initialLessons = [];
  try {
    ({ lessons: initialLessons } = await catalogClient.nextBatch());
    if (initialLessons.length) {
      lessonCatalog = initialLessons;
      showToast(`${initialLessons.length} trusted source lessons loaded`);
    }
  } catch {
    // The bundled demo remains available when no generated catalog exists.
  } finally {
    loadingMore = false;
  }
  if (!initialLessons.length) {
    if (await requestReplenishment()) scheduleCatalogRefresh();
  }
}

async function loadCatalogBatch({ refresh = false, announce = true } = {}) {
  if (!catalogClient || loadingMore) return [];
  loadingMore = true;
  try {
    const { lessons: newLessons } = await catalogClient.nextBatch({ refresh });
    if (newLessons.length) {
      lessonCatalog = [...lessonCatalog, ...newLessons];
      appendLessons(rankLessons(newLessons, profile));
      if (announce) showToast(`${newLessons.length} more lessons loaded`);
    }
    return newLessons;
  } catch {
    if (announce) showToast('Could not load more lessons. Your current feed is still available.');
    return [];
  } finally {
    loadingMore = false;
  }
}

async function maybeLoadMore(lesson) {
  if (!catalogClient || loadingMore) return;
  const articles = [...feed.querySelectorAll('.lesson')];
  const activeIndex = articles.findIndex((article) => article.dataset.lessonId === lesson.id);
  if (activeIndex < 0) return;
  const remaining = articles.length - activeIndex - 1;
  if (remaining > LOW_WATER_UNSEEN) return;

  if (catalogClient.hasMore) {
    await loadCatalogBatch();
    return;
  }

  const now = Date.now();
  if (!lastCatalogRefreshAt || now - lastCatalogRefreshAt >= CATALOG_REFRESH_THROTTLE_MS) {
    lastCatalogRefreshAt = now;
    const refreshed = await loadCatalogBatch({ refresh: true, announce: false });
    if (refreshed.length) {
      showToast(`${refreshed.length} more lessons loaded`);
      return;
    }
  }

  if (now - replenishRequestedAt < REFILL_COOLDOWN_MS) return;
  replenishRequestedAt = now;
  if (await requestReplenishment()) scheduleCatalogRefresh();
}

async function requestReplenishment() {
  try {
    const response = await fetch('/api/replenish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestedCount: 20, reason: 'low-buffer' }),
    });
    if (!response.ok) return false;
    const result = await response.json().catch(() => ({}));
    if (result.queued) showToast('More lessons requested');
    else if (result.reason === 'active') showToast('More lessons are already being prepared');
    return true;
  } catch {
    return false;
  }
}

function scheduleCatalogRefresh(attempt = 0) {
  if (replenishPollTimer) return;
  const delay = CATALOG_REFRESH_DELAYS_MS[attempt];
  if (delay === undefined) return;
  replenishPollTimer = setTimeout(async () => {
    replenishPollTimer = null;
    const refreshed = await loadCatalogBatch({ refresh: true, announce: false });
    if (refreshed.length) {
      showToast(`${refreshed.length} more lessons loaded`);
      return;
    }
    scheduleCatalogRefresh(attempt + 1);
  }, delay);
}

function finishActiveView() {
  if (!activeView) return;
  const seconds = (performance.now() - activeView.startedAt) / 1000;
  if (seconds >= 2) record(activeView.lesson, 'view', { seconds }, true);
  if (seconds < 1.5) record(activeView.lesson, 'skip', {}, true);
  activeView = null;
}

function updateSaveButton(button, lessonId) {
  const isSaved = saved.has(lessonId);
  button.setAttribute('aria-pressed', String(isSaved));
  button.querySelector('span:first-child').textContent = isSaved ? '◆' : '□';
  button.querySelector('.action-label').textContent = isSaved ? 'Saved' : 'Save';
}

function updateSavedCount() {
  const count = document.querySelector('#saved-count');
  count.hidden = saved.size === 0;
  count.textContent = saved.size;
}

function openReading(lesson) {
  document.querySelector('#reading-title').textContent = lesson.title;
  const content = document.querySelector('#reading-content');
  content.replaceChildren();

  lesson.pages.forEach((page, index) => {
    const section = document.createElement('section');
    const kicker = document.createElement('p');
    kicker.className = 'eyebrow';
    kicker.textContent = `${index + 1} · ${displayKicker(page, index, lesson, ideaCountFor(lesson))}`;
    section.append(kicker);
    if (page.title) {
      const title = document.createElement('h3');
      title.textContent = page.title;
      section.append(title);
    }
    if (page.image) section.append(renderLessonImage(page.image));
    if (page.lead) {
      const lead = document.createElement('p');
      lead.className = 'page-lead';
      lead.textContent = page.lead;
      section.append(lead);
    }
    for (const paragraph of page.text || []) {
      const text = document.createElement('p');
      text.textContent = paragraph;
      section.append(text);
    }
    if (page.bullets) {
      const list = document.createElement('ul');
      page.bullets.forEach((item) => {
        const li = document.createElement('li');
        li.textContent = item;
        list.append(li);
      });
      section.append(list);
    }
    if (page.dataTable) section.append(renderDataTable(page.dataTable));
    if (page.recall) {
      if (page.recall.prompt) {
        const prompt = document.createElement('p');
        prompt.className = 'recall-prompt';
        prompt.textContent = page.recall.prompt;
        section.append(prompt);
      }
      if (Array.isArray(page.recall.items) && page.recall.items.length) {
        const list = document.createElement('ol');
        list.className = 'reading-recall-list';
        for (const item of page.recall.items) {
          const entry = document.createElement('li');
          if (item.type === 'choice') {
            const prompt = document.createElement('p');
            prompt.className = 'recall-choice-prompt';
            prompt.textContent = item.prompt;
            entry.append(prompt);
            if (item.context) {
              const context = document.createElement('blockquote');
              context.className = 'recall-quote';
              context.textContent = item.context;
              entry.append(context);
            }
            const answer = document.createElement('p');
            answer.className = 'reading-recall-answer';
            answer.textContent = `Answer: ${item.answer}`;
            entry.append(answer);
          } else {
            appendClozePrompt(entry, item.prompt, item.answer, true);
          }
          list.append(entry);
        }
        section.append(list);
      } else if (page.recall.revealText) {
        const answer = document.createElement('blockquote');
        answer.textContent = page.recall.revealText;
        section.append(answer);
      }
    }
    if (page.quiz) {
      const question = document.createElement('h3');
      question.textContent = page.quiz.question;
      const answer = document.createElement('p');
      answer.textContent = `Answer: ${page.quiz.answers[page.quiz.correct]}. ${page.quiz.explanation}`;
      section.append(question, answer);
    }
    content.append(section);
  });

  const source = document.createElement('a');
  source.href = lesson.source.revisionUrl || lesson.source.url;
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.textContent = `Read the original source: ${lesson.source.label} ↗`;
  content.append(source);
  dialogs.reading.showModal();
}

function openWhy(lesson) {
  const content = document.querySelector('#why-content');
  content.replaceChildren();
  const title = document.createElement('h3');
  title.textContent = lesson.title;
  const list = document.createElement('ul');
  list.className = 'reason-list';
  for (const reason of describeScore(lesson, profile)) {
    const item = document.createElement('li');
    item.textContent = reason;
    list.append(item);
  }
  const note = document.createElement('p');
  note.className = 'privacy-note';
  note.textContent = `Exploration is set to ${Math.round(profile.exploration * 100)}%. Topic repetition is penalized so a single interest cannot take over the whole feed. This prototype ranks only at load or when you update your tuning, avoiding surprise reordering while you read.`;
  content.append(title, list, note);
  dialogs.why.showModal();
}

function openSaved() {
  const list = document.querySelector('#saved-list');
  list.replaceChildren();
  const savedLessons = lessonCatalog.filter((lesson) => saved.has(lesson.id));
  if (!savedLessons.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'Nothing saved yet. Use Save on a lesson to build a small library for later.';
    list.append(empty);
  }
  for (const lesson of savedLessons) {
    const button = document.createElement('button');
    button.className = 'saved-item';
    button.type = 'button';
    const meta = document.createElement('span');
    meta.textContent = `${lesson.topics.join(' · ')} · ${lesson.durationMinutes} min`;
    button.append(meta, document.createTextNode(lesson.title));
    button.addEventListener('click', () => {
      dialogs.saved.close();
      document.querySelector(`[data-lesson-id="${lesson.id}"]`)?.scrollIntoView({ behavior: 'smooth' });
    });
    list.append(button);
  }
  dialogs.saved.showModal();
}

function openProfile() {
  const content = document.querySelector('#profile-content');
  const completed = profile.events.filter((event) => event.type === 'complete').length;
  const correct = profile.events.filter((event) => event.type === 'quiz_correct').length;
  content.innerHTML = `
    <div class="profile-stats"><div class="profile-stat"><strong>${completed}</strong><span>lesson completions</span></div><div class="profile-stat"><strong>${correct}</strong><span>correct recalls</span></div><div class="profile-stat"><strong>${saved.size}</strong><span>saved lessons</span></div></div>
    <h3>Topic affinity</h3><div class="affinity-list">${getTopics().map((topic) => {
      const value = profile.topics[topic] || 0;
      const width = Math.min(100, Math.max(3, Math.abs(value) / 4 * 100));
      return `<div class="affinity-row"><span>${topic}</span><div class="affinity-track"><div class="affinity-fill" style="width:${width}%"></div></div><span>${value > 0 ? '+' : ''}${value.toFixed(1)}</span></div>`;
    }).join('')}</div>
    <p class="privacy-note">These signals live in this browser’s local storage. There is no account, analytics SDK, or recommendation server in this prototype. Clearing site data erases the profile.</p>`;
  dialogs.profile.showModal();
}

function renderTopicOptions() {
  const container = document.querySelector('#topic-options');
  container.replaceChildren();
  for (const topic of getTopics()) {
    const label = document.createElement('label');
    label.className = 'topic-option';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = topic;
    input.checked = profile.selectedTopics.includes(topic);
    const text = document.createElement('span');
    text.textContent = topic;
    label.append(input, text);
    container.append(label);
  }
  document.querySelector('#exploration').value = Math.round(profile.exploration * 100);
}

function getTopics() {
  const catalogTopics = lessonCatalog.flatMap((lesson) => lesson.topics);
  return [...new Set([...demoTopics, ...catalogTopics])].sort((a, b) => a.localeCompare(b));
}

function showToast(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('show');
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

document.querySelector('#tune-button').addEventListener('click', () => {
  renderTopicOptions();
  dialogs.tune.showModal();
});
document.querySelector('#saved-nav').addEventListener('click', openSaved);
document.querySelector('#profile-nav').addEventListener('click', openProfile);
document.querySelector('#feed-nav').addEventListener('click', () => feed.scrollTo({ top: 0, behavior: 'smooth' }));
document.querySelectorAll('.close-dialog').forEach((button) => {
  button.addEventListener('click', () => button.closest('dialog').close());
});

dialogs.tune.addEventListener('close', () => {
  if (dialogs.tune.returnValue !== 'save') return;
  profile.selectedTopics = [...document.querySelectorAll('#topic-options input:checked')].map((input) => input.value);
  profile.exploration = Number(document.querySelector('#exploration').value) / 100;
  persistProfile();
  renderFeed();
  showToast('Your feed has been re-ranked');
});

document.querySelector('#reset-profile').addEventListener('click', () => {
  if (!window.confirm('Reset your topic signals, event history, and saved lessons on this device?')) return;
  profile = emptyProfile();
  saved = new Set();
  localStorage.removeItem(PROFILE_KEY);
  localStorage.removeItem(SAVED_KEY);
  dialogs.tune.close();
  renderFeed();
  showToast('Local learning profile reset');
});

window.addEventListener('pagehide', finishActiveView);
await initializeCatalog();
renderFeed();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
