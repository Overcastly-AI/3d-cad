/** A note is one line of text on the sheet, however it was typed or pasted. */

/** *text* as it is stored: line breaks become spaces. */
export const oneLine = (text: string): string =>
  text.replace(/\s*[\n\v\f\r\u0085\u2028\u2029]+\s*/g, " ").trim();

/** *text* as the sheet prints it (`plain_text` in the geometry service): accents
 * composed, and no control or invisible characters. */
export const printedText = (text: string): string =>
  text
    .normalize("NFC")
    .replace(/[^\S\ufeff]|\x85/g, " ")
    .replace(/[\ufffe\uffff\p{Cc}\p{Cf}\p{Cs}]/gu, "");
