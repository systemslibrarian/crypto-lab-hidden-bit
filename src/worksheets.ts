import { renderWorksheet } from './experiments/worksheet';
import './experiments/worksheet.css';
import { BELLARE_CREDIT, LECTURE_CREDIT } from './game/lecture/credit';
import { LECTURE_DEFINITIONS, lectureExercises } from './game/lecture/exercises';

import { READING_DATA } from './game/lecture/reading';

const instructor = document.documentElement.dataset.worksheet === 'instructor';
const refs = new Map(LECTURE_DEFINITIONS.map((definition) => [definition.id, definition.ref]));

renderWorksheet(document.querySelector<HTMLElement>('#worksheet')!, {
  reading: READING_DATA,
  lab: 'HIDDEN BIT',
  labHref: '../#challenge',
  title: 'Security games: distinguish, then measure (H1–H15)',
  instructor,
  exercises: lectureExercises('weak'),
  refOf: (exercise) => refs.get(exercise.id) ?? exercise.id,
  credits: [
    { text: LECTURE_CREDIT },
    BELLARE_CREDIT,
    { text: 'H14–H15: Dual Counter Mode was designed by M. Boyle and C. Salter (NSA, 2001); the attacks are from P. Donescu, V. D. Gligor and D. Wagner (2001).', href: 'https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf' },
  ],
  kitHref: '../hidden-bit-python-kit.zip',
  otherVersionHref: instructor ? './' : './instructor.html',
});
