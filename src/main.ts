import '@fontsource-variable/newsreader/wght.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './style.css';
import { runKnownAnswerTests } from './kats';
import { initCca } from './ui/cca';
import { query } from './ui/dom';
import { initCpa } from './ui/cpa';
import { initForgery } from './ui/forgery';
import { initGgm } from './ui/ggm';
import { hydrateIcons } from './ui/icons';
import { initReduction } from './ui/reduction';
import { initHybridProof } from './ui/hybridProof';
import { initMultiKey } from './ui/multiKey';
import { initSwitching } from './ui/switching';
import { initTcr } from './ui/tcr';
import { initBlumMicali } from './ui/blumMicali';
import { initStudent } from './ui/student';

function initTabs(): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const activate = (tab: HTMLButtonElement, focus = false, updateHash = false): void => {
    for (const candidate of tabs) {
      const selected = candidate === tab;
      candidate.setAttribute('aria-selected', String(selected));
      candidate.tabIndex = selected ? 0 : -1;
      const panelId = candidate.getAttribute('aria-controls');
      if (panelId) query<HTMLElement>(`#${panelId}`).hidden = !selected;
    }
    if (updateHash) {
      const panelId = tab.getAttribute('aria-controls');
      if (panelId) history.replaceState(null, '', `#${panelId}`);
    }
    if (focus) tab.focus();
  };
  /** Brings the opened panel's top to just under the sticky top bar (its scroll-margin-top). */
  const showPanel = (tab: HTMLButtonElement): void => {
    document.getElementById(tab.getAttribute('aria-controls') ?? '')?.scrollIntoView({ block: 'start' });
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', (event) => {
      activate(tab, false, true);
      // Pointer clicks only: from the keyboard, and from the beginner path, the strip stays in view.
      if (event.detail > 0) showPanel(tab);
    });
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      let target = index;
      if (event.key === 'ArrowLeft') target = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'ArrowRight') target = (index + 1) % tabs.length;
      if (event.key === 'Home') target = 0;
      if (event.key === 'End') target = tabs.length - 1;
      activate(tabs[target]!, true, true);
    });
  });
  const activateFromHash = (): void => {
    // A "Share my solution" link (#share=…) opens the adversary panel it was made in.
    const legacy = ['#student-adversary', '#attack-challenge'].includes(location.hash);
    if (legacy) history.replaceState(null, '', '#challenge');
    const hash = location.hash.startsWith('#share=') ? 'challenge' : location.hash.slice(1);
    const tab = tabs.find((candidate) => candidate.id === hash || candidate.getAttribute('aria-controls') === hash);
    if (!tab) return;
    activate(tab);
    // The panel was still hidden when the browser looked for the fragment, so bring it into view here.
    showPanel(tab);
  };
  window.addEventListener('hashchange', activateFromHash);
  activateFromHash();
}

/**
 * The beginner path links to exhibits. A link opens its tab through the tab's
 * own click handler, so the URL hash and the selected tab stay in step, then
 * brings the exhibit strip into view and focuses the tab. A Challenge link also
 * selects its exercise, unless a run is in progress. Without this script each
 * link still works as a plain #panel or #challenge anchor.
 */
function initBeginnerRoute(): void {
  const route = document.querySelector<HTMLElement>('.beginner-route');
  if (!route) return;
  route.addEventListener('click', (event) => {
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[data-route-tab]');
    const tab = link ? document.getElementById(link.dataset.routeTab ?? '') : null;
    if (!link || !(tab instanceof HTMLButtonElement)) return;
    event.preventDefault();
    const exercise = link.dataset.routeExercise;
    const select = document.querySelector<HTMLSelectElement>('#student-exercise');
    if (exercise && select && !select.disabled && select.value !== exercise) {
      select.value = exercise;
      select.dispatchEvent(new Event('change'));
    }
    tab.click();
    document.querySelector<HTMLElement>('.exhibit-nav')?.scrollIntoView({ block: 'start' });
    tab.focus({ preventScroll: true });
  });
}

/** Lands a link to Further reading, and to #lecture-reading, the address the section had before. */
function landOnFurtherReading(): void {
  if (location.hash === '#lecture-reading') history.replaceState(null, '', '#further-reading');
  if (location.hash === '#further-reading') query<HTMLElement>('#further-reading').scrollIntoView({ block: 'start' });
}

function renderKatStatus(): void {
  const strip = query<HTMLElement>('#kat-strip');
  const summary = query<HTMLElement>('#kat-summary');
  const results = runKnownAnswerTests();
  const passed = results.filter((result) => result.passed).length;
  strip.dataset.state = passed === results.length ? 'pass' : 'fail';
  strip.querySelector('.kat-mark')!.innerHTML = `<i data-lucide="${passed === results.length ? 'check-circle-2' : 'x-circle'}"></i>`;
  strip.querySelector('strong')!.textContent = passed === results.length ? 'Instruments agree' : 'Known-answer mismatch';
  summary.textContent = `${passed}/${results.length} published vector cases pass: FIPS 197 AES, RFC 6979 ECDSA, RFC 8032 Ed25519.`;
}

initTabs();
initBeginnerRoute();
renderKatStatus();
hydrateIcons();
// Exhibit 01 draws itself once its RSA key exists, which can move everything below it: land again then.
void initCpa().then(landOnFurtherReading);
initCca();
initForgery();
initSwitching();
initGgm();
initReduction();
initMultiKey();
void initHybridProof();
initTcr();
initStudent();
initBlumMicali();
window.addEventListener('hashchange', landOnFurtherReading);
landOnFurtherReading();
