import { lessons as demoLessons, topics as demoTopics } from './lessons.js';
import { CatalogClient } from './catalog-client.js';
import { applySignal, cleanProfile, describeScore, emptyProfile, rankLessons } from './recommender.js';

const PROFILE_KEY = 'openlearn.profile.v1';
const SAVED_KEY = 'openlearn.saved.v1';
const LOW_WATER_UNSEEN = 8;
const REFILL_COOLDOWN_MS = 5 * 60 * 1000;
const CATALOG_REFRESH_THROTTLE_MS = 15 * 1000;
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
  section.className = 'page';
  section.setAttribute('aria-label', `Page ${index + 1} of ${lesson.pages.length}`);

  const kicker = document.createElement('p');
  kicker.className = 'page-kicker';
  kicker.textContent = page.kicker;
  section.append(kicker);

  if (page.title) {
    const title = document.createElement('h3');
    title.textContent = page.title;
    section.append(title);
  }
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
    for (const item of page.bullets) {
      const li = document.createElement('li');
      li.textContent = item;
      list.append(li);
    }
    section.append(list);
  }
  if (page.visual) section.append(renderVisual(page.visual));
  if (page.video) section.append(renderVideo(page.video));
  if (page.simulation === 'compound') section.append(renderCompoundSimulation());
  if (page.dataTable) section.append(renderDataTable(page.dataTable));
  if (page.quiz) section.append(renderQuiz(page.quiz, lesson));
  if (page.recall) section.append(renderRecall(page.recall, lesson));

  if (index < lesson.pages.length - 1) {
    const hint = document.createElement('span');
    hint.className = 'page-hint';
    hint.innerHTML = 'Swipe for the next idea <b aria-hidden="true">→</b>';
    section.append(hint);
  }
  return section;
}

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
  const prompt = document.createElement('p');
  prompt.className = 'recall-prompt';
  prompt.textContent = recall.prompt;
  const revealButton = document.createElement('button');
  revealButton.type = 'button';
  revealButton.className = 'secondary-button';
  revealButton.textContent = recall.answerLabel || 'Show source excerpt';
  const excerpt = document.createElement('blockquote');
  excerpt.className = 'recall-excerpt';
  excerpt.textContent = recall.revealText;
  excerpt.hidden = true;
  const ratings = document.createElement('div');
  ratings.className = 'recall-ratings';
  ratings.hidden = true;

  revealButton.addEventListener('click', () => {
    excerpt.hidden = false;
    ratings.hidden = false;
    revealButton.hidden = true;
  });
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
  wrapper.append(prompt, revealButton, excerpt, ratings);
  return wrapper;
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
  try {
    const { lessons: initialLessons } = await catalogClient.nextBatch();
    if (initialLessons.length) {
      lessonCatalog = initialLessons;
      showToast(`${initialLessons.length} trusted source lessons loaded`);
    }
  } catch {
    // The bundled demo remains available when no generated catalog exists.
  } finally {
    loadingMore = false;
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

function scheduleCatalogRefresh(attempt = 1) {
  if (replenishPollTimer) return;
  replenishPollTimer = setTimeout(async () => {
    replenishPollTimer = null;
    const refreshed = await loadCatalogBatch({ refresh: true, announce: false });
    if (refreshed.length) {
      showToast(`${refreshed.length} more lessons loaded`);
      return;
    }
    if (attempt < 2) scheduleCatalogRefresh(attempt + 1);
  }, attempt === 1 ? 8000 : 20000);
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
    kicker.textContent = `${index + 1} · ${page.kicker}`;
    section.append(kicker);
    if (page.title) {
      const title = document.createElement('h3');
      title.textContent = page.title;
      section.append(title);
    }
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
      const prompt = document.createElement('h3');
      prompt.textContent = page.recall.prompt;
      const answer = document.createElement('blockquote');
      answer.textContent = page.recall.revealText;
      section.append(prompt, answer);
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
