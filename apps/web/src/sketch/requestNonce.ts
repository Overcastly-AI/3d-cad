/**
 * The nonce every network request the store arms carries (trim/extend, offset,
 * mirror, fillet/chamfer). PartPage's effects fire once per NEW nonce and
 * remember the last one they served.
 *
 * ONE SEQUENCE FOR THE LIFE OF THE PAGE, NEVER DERIVED FROM THE LAST REQUEST
 * (helical-gear gaps G7 and G12). Each request used to be `previous.nonce + 1`,
 * and every success clears the request to null, so the next one started again
 * at 1: equal to the nonce the effect had just served, so it was dropped, and
 * `editBusy` stayed set with nothing in flight. The gear test's keyway saw it
 * as "Trim cut the circle top, then did nothing" and an Undo stuck on
 * "Finishing the last edit…": every second geometry edit of a session was lost.
 */
let requestNonce = 0;
export const nextRequestNonce = (): number => {
  requestNonce += 1;
  return requestNonce;
};
