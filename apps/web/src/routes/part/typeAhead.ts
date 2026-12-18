/**
 * Type held characters into the field a newly opened command focuses.
 *
 * A command opens on the next render and focuses its first field on mount
 * (`autoFocus`), so the text is typed after two frames. The field is a React
 * controlled input, so its value is set through the native setter and an
 * `input` event, which is how React sees a keystroke. The field selects its
 * contents on focus, so the held text replaces the default, as typing would.
 * Only a field inside an open command's card takes it (`data-editor-card`):
 * if the command focused nothing, the text is dropped, never typed elsewhere.
 */
export function typeIntoFocusedField(text: string): void {
  const type = () => {
    const field = document.activeElement;
    if (!(field instanceof HTMLInputElement)) return;
    if (field.closest("[data-editor-card]") === null) return;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    if (setter === undefined) return;
    setter.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  requestAnimationFrame(() => requestAnimationFrame(type));
}
