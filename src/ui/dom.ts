export type Child = Node | string | number | null | false | undefined;

export interface Props {
  class?: string;
  id?: string;
  title?: string;
  /** Accessible name, for things that show no text. */
  label?: string;
  /** Screen readers announce changes inside this element. */
  live?: boolean;
  disabled?: boolean;
  /** For a label: the id of the field it names. */
  for?: string;
  onclick?: () => void;
}

/** Tiny element builder: h('button', { class: 'primary', onclick }, 'Pass'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.id) el.id = props.id;
  if (props.title) el.title = props.title;
  if (props.label) el.setAttribute('aria-label', props.label);
  if (props.live) el.setAttribute('aria-live', 'polite');
  if (props.disabled) el.setAttribute('disabled', '');
  if (props.for) el.setAttribute('for', props.for);
  if (props.onclick) el.addEventListener('click', props.onclick);
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(typeof kid === 'object' ? kid : String(kid));
  }
  return el;
}
