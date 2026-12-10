import type { StudentExerciseCard } from '../../experiments/types';

/**
 * Further reading for the lecture-note exercises: the papers each exercise
 * comes from or answers, chosen from the lab owner's Crypto Papers library
 * (Master Catalog id in `library`) and read there before being cited.
 *
 * The DOI goes in the link, never in the card's note text: the card sits in
 * the page's result region, where e2e/verdict-audit.ts treats any decimal
 * fraction (and "10.1137" is one) as a measurement. The worksheets print each
 * DOI in full, because they are meant to be read on paper.
 *
 * Every DOI and page range was checked against its Crossref record on
 * 10 Dec 2026; reading.test.ts pins the list.
 */
export interface Paper {
  readonly doi: string;
  /** Full citation, as printed in the card note and the worksheets. */
  readonly cite: string;
  /** Short form for the link label. */
  readonly short: string;
  /** Master Catalog paper id of the copy that was read. */
  readonly library: string;
}

export const PAPERS = {
  lubyRackoff: {
    doi: '10.1137/0217022',
    cite: 'M. Luby and C. Rackoff, “How to Construct Pseudorandom Permutations from Pseudorandom Functions,” SIAM Journal on Computing 17(2), 1988, pp. 373–386',
    short: 'Luby and Rackoff (SIAM J. Comput. 1988)',
    library: 'CL19015',
  },
  bht: {
    doi: '10.1145/2976749.2978390',
    cite: 'M. Bellare, V. T. Hoang and S. Tessaro, “Message-Recovery Attacks on Feistel-Based Format Preserving Encryption,” ACM CCS 2016, pp. 444–455',
    short: 'Bellare, Hoang and Tessaro (CCS 2016)',
    library: 'CL394',
  },
  bdjr: {
    doi: '10.1109/SFCS.1997.646128',
    cite: 'M. Bellare, A. Desai, E. Jokipii and P. Rogaway, “A Concrete Security Treatment of Symmetric Encryption,” FOCS 1997, pp. 394–403',
    short: 'Bellare, Desai, Jokipii and Rogaway (FOCS 1997)',
    library: 'CL18215',
  },
  brs: {
    doi: '10.1007/3-540-45708-9_21',
    cite: 'J. Black, P. Rogaway and T. Shrimpton, “Black-Box Analysis of the Block-Cipher-Based Hash-Function Constructions from PGV,” CRYPTO 2002, pp. 320–335',
    short: 'Black, Rogaway and Shrimpton (CRYPTO 2002)',
    library: 'EP2002-0066',
  },
  jutla: {
    doi: '10.1007/3-540-44987-6_32',
    cite: 'C. S. Jutla, “Encryption Modes with Almost Free Message Integrity,” EUROCRYPT 2001, pp. 529–544',
    short: 'Jutla (EUROCRYPT 2001)',
    library: 'EP2000-0039',
  },
} as const satisfies Record<string, Paper>;

export type PaperKey = keyof typeof PAPERS;

/** What to read, per exercise id, and what to look for in it. */
export const READING: Readonly<Record<string, readonly { readonly paper: PaperKey; readonly why: string }[]>> = {
  'prf-feistel-2': [{ paper: 'lubyRackoff', why: 'Section 5 gives this two-round distinguisher before proving that three rounds are pseudorandom.' }],
  'prf-ff1-small-domain': [{ paper: 'bht', why: 'It goes past distinguishing: on small domains it recovers messages from the FF1 and FF3 standards.' }],
  'lr-ecb': [{ paper: 'bdjr', why: 'It defines the left-or-right and real-or-random games used here and shows they are equivalent up to a factor of two.' }],
  'ror-xor-chain': [{ paper: 'bdjr', why: 'It defines the real-or-random game used here and analyses the counter (XOR) and CBC modes in it.' }],
  'ror-cbc-chained-iv': [{ paper: 'bdjr', why: 'Its CBC analysis gives every message a fresh random IV, which is exactly what chaining the IV gives up.' }],
  'cr-cipher-as-hash': [{ paper: 'brs', why: 'It classifies all 64 ways to build a compression function from a block cipher, in a model where the cipher is ideal. Compare this one, which has no feed-forward, with Davies–Meyer in H13.' }],
  'cr-dm-des': [{ paper: 'brs', why: 'It proves Davies–Meyer collision resistant when the block cipher is ideal. DES is not: its complementation property is what this attack uses.' }],
  'ror-dcm-v1': [{ paper: 'jutla', why: 'DCM was offered as a lower-latency alternative to this paper’s IAPM. IAPM derives its whitening sequence from a fresh IV under a second key, the same idea as this lab’s sound control.' }],
  'ror-dcm-v2': [{ paper: 'jutla', why: 'IAPM, the mode DCM set out to speed up, derives each message’s offsets from a fresh IV under a second key, not from a public sequence number.' }],
};

/** The card with its reading appended: one note per paper and one DOI link. */
export function withReading(id: string, card: StudentExerciseCard): StudentExerciseCard {
  const reading = READING[id];
  if (!reading?.length) return card;
  return {
    ...card,
    notes: [...(card.notes ?? []), ...reading.map(({ paper, why }) => `Read: ${PAPERS[paper].cite}. ${why}`)],
    links: [...(card.links ?? []), ...reading.map(({ paper }) => ({ href: `https://doi.org/${PAPERS[paper].doi}`, label: `${PAPERS[paper].short}, via its DOI` }))],
  };
}

/**
 * The page's own "Further reading" section, built from the same list so it
 * cannot drift from the cards. It sits outside <main>, so it may print each
 * DOI as text. `refOf` maps an exercise id to its short reference (H4, A6).
 */
export function readingSectionMarkup(refOf: (id: string) => string, escape: (text: string) => string): string {
  const items = (Object.keys(PAPERS) as PaperKey[]).map((key) => {
    const ids = Object.entries(READING).filter(([, entries]) => entries.some((entry) => entry.paper === key)).map(([id]) => id);
    if (!ids.length) return '';
    const paper = PAPERS[key];
    return `<li><span class="reading-refs">${escape(ids.map(refOf).join(', '))}</span> ${escape(paper.cite)}. <a href="https://doi.org/${escape(paper.doi)}">doi:${escape(paper.doi)}</a></li>`;
  }).join('');
  return `<p class="section-index">FURTHER READING</p>
    <h2 id="lecture-reading-title">The papers behind the lecture-note exercises</h2>
    <p>Each of these is cited on its exercise’s card, with what to look for in it, and printed on the worksheets.</p>
    <ul class="reading-list">${items}</ul>`;
}
