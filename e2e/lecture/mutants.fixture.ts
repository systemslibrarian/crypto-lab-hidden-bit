import { mountStudentWorkspace } from '../../src/experiments';
import '../../src/experiments/style.css';
import { lectureExercises, type LectureVariant } from '../../src/game/lecture/exercises';

/**
 * TEST-ONLY. The same real workspace, runtimes and game adapters, with both
 * supported shared-component languages. Never imported by the installed app.
 * Weak controls preserve JavaScript compatibility coverage; sound controls
 * preserve both languages' existing weakness-removal evidence.
 */
export function mountControls(variant: LectureVariant): void {
  const panel = document.createElement('section');
  panel.id = 'challenge';
  document.body.append(panel);
  mountStudentWorkspace(panel, {
    kind: 'Distinguish',
    level: 'Advanced',
    goal: 'Exercise the shared workspace against the specified construction.',
    languages: ['python', 'javascript'],
    exercises: lectureExercises(variant),
    rules: `${variant === 'sound' ? 'Sound-construction mutation' : 'Weak-construction compatibility'} control behind the lecture exercises’ oracle interfaces.`,
    primer: false,
    // This fixture is built without the site's base; files remain under it.
    pyodideUrl: new URL('pyodide/', window.location.href).href,
  });
}

export function mountSoundControls(): void { mountControls('sound'); }
