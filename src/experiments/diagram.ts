/**
 * A tiny builder for construction diagrams on exercise cards. Diagrams are
 * drawn from these primitives in the workspace's own tokens (see style.css,
 * .sd-* classes), so every lab's cards share one visual language. Output is
 * trusted markup produced by exercise adapters, never by student input.
 */

type Point = readonly [number, number];

const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface DiagramBuilder {
  /** A labelled block: an operation (E_K, π, h) or, with kind 'key', a secret. */
  box(x: number, y: number, w: number, h: number, label: string, kind?: 'op' | 'key'): DiagramBuilder;
  /** An XOR node centred at (x, y). */
  xor(x: number, y: number): DiagramBuilder;
  /** A polyline; the last segment ends in an arrowhead unless arrow is false. */
  line(points: readonly Point[], arrow?: boolean): DiagramBuilder;
  /** Text, centred by default; dim text is for secondary labels. */
  text(x: number, y: number, label: string, options?: { anchor?: 'start' | 'middle' | 'end'; dim?: boolean }): DiagramBuilder;
  toString(): string;
}

/** Start a diagram. `label` is the accessible name: describe the data flow in words. */
export function diagram(width: number, height: number, label: string): DiagramBuilder {
  const parts: string[] = [];
  const builder: DiagramBuilder = {
    box(x, y, w, h, text, kind = 'op') {
      parts.push(`<rect class="${kind === 'key' ? 'sd-key' : 'sd-box'}" x="${x}" y="${y}" width="${w}" height="${h}" rx="4"/>`);
      parts.push(`<text class="sd-text" x="${x + w / 2}" y="${y + h / 2 + 4}" text-anchor="middle">${esc(text)}</text>`);
      return builder;
    },
    xor(x, y) {
      parts.push(`<circle class="sd-box" cx="${x}" cy="${y}" r="9"/><path class="sd-line" d="M${x - 6} ${y}H${x + 6}M${x} ${y - 6}V${y + 6}"/>`);
      return builder;
    },
    line(points, arrow = true) {
      if (points.length < 2) return builder;
      parts.push(`<polyline class="sd-line" points="${points.map(([x, y]) => `${x},${y}`).join(' ')}"/>`);
      if (arrow) {
        const [x1, y1] = points[points.length - 2]!;
        const [x2, y2] = points[points.length - 1]!;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const wing = (offset: number): string => `${(x2 - 8 * Math.cos(angle + offset)).toFixed(1)},${(y2 - 8 * Math.sin(angle + offset)).toFixed(1)}`;
        parts.push(`<polygon class="sd-arrow" points="${x2},${y2} ${wing(0.45)} ${wing(-0.45)}"/>`);
      }
      return builder;
    },
    text(x, y, text, options = {}) {
      parts.push(`<text class="${options.dim ? 'sd-dim' : 'sd-text'}" x="${x}" y="${y}" text-anchor="${options.anchor ?? 'middle'}">${esc(text)}</text>`);
      return builder;
    },
    toString() {
      return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}" focusable="false">${parts.join('')}</svg>`;
    },
  };
  return builder;
}
