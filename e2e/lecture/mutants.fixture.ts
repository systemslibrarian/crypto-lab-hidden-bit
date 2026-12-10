import { mountStudentWorkspace } from '../../src/experiments';
import '../../src/experiments/style.css';
import { lectureExercises } from '../../src/game/lecture/exercises';

/**
 * TEST-ONLY. Mounts the real shared workspace (editor, runner, isolated
 * iframe/worker runtime, accounting) with every lecture exercise's SOUND
 * construction behind the same oracle interface. Never imported by the app.
 */
export function mountSoundControls(): void {
  const panel = document.createElement('section');
  panel.id = 'student-adversary';
  document.body.append(panel);
  mountStudentWorkspace(panel, {
    exercises: lectureExercises('sound'),
    rules: 'Mutation control: sound constructions behind the lecture exercises’ oracle interfaces.',
    primer: false,
    // This fixture is built without the site's base; Pyodide is still served under it.
    pyodideUrl: new URL('pyodide/', window.location.href).href,
  });
}
