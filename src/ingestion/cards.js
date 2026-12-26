import { splitSourceSentences } from './text.js';

export const CARD_MAX_LEAD = 320;
export const CARD_MAX_SUPPORT = 190;
export const CARD_MAX_TOTAL = 520;
export const MAX_IDEA_CARDS = 4;

export function buildConciseCard(section, pageTitle, index) {
  const sentences = splitSourceSentences(section.paragraphs);
  if (!sentences.length) return null;

  const preferredLeadIndex = sentences.findIndex((sentence) => sentence.length >= 30 && sentence.length <= CARD_MAX_LEAD);
  const leadIndex = preferredLeadIndex >= 0 ? preferredLeadIndex : 0;
  let lead = sentences[leadIndex];
  let excerpted = false;
  if (lead.length > CARD_MAX_LEAD) {
    const cut = lead.slice(0, CARD_MAX_LEAD - 1);
    const boundary = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '), cut.lastIndexOf(', '), cut.lastIndexOf(' '));
    lead = `${cut.slice(0, boundary > CARD_MAX_LEAD * 0.5 ? boundary : cut.length).trim().replace(/[,;:.]$/, '')}…`;
    excerpted = true;
  }

  let support = null;
  for (let i = leadIndex + 1; i < sentences.length; i += 1) {
    const candidate = sentences[i];
    if (candidate.length >= 30
      && candidate.length <= CARD_MAX_SUPPORT
      && lead.length + candidate.length <= CARD_MAX_TOTAL) {
      support = candidate;
      break;
    }
  }

  return {
    title: index === 0 ? pageTitle : section.title,
    lead,
    text: support ? [support] : [],
    sourceSection: section.title,
    excerpted: excerpted || sentences.length > (support ? 2 : 1),
  };
}

export function buildIdeaCards(sections, pageTitle, { maxCards = MAX_IDEA_CARDS } = {}) {
  const pages = [];
  for (const section of sections) {
    const card = buildConciseCard(section, pageTitle, pages.length);
    if (!card) continue;
    pages.push(card);
    if (pages.length >= maxCards) break;
  }
  if (!pages.length) throw new Error(`Could not build idea cards for ${pageTitle}`);
  pages.forEach((card, index) => {
    card.kicker = index === 0 ? 'Overview' : `Idea ${index + 1} of ${pages.length}`;
    if (!card.title) delete card.title;
  });
  return pages;
}
