/** App symbol (a car's leap over the ravine, cut out of the Nassau tile) and the name in the heading face. */
export const LOGO_SYMBOL =
  "M0 0H68V68H0ZM0 47L24 38.5V57H0ZM44 43L68 47V57H44ZM11 27.5Q34 5 57 27.5L52.6 31.4Q34 14 15.4 31.4Z";
export function Logo() {
  return (
    <>
      <svg className="app-mark" viewBox="0 0 68 68" width="25" height="25" fill="currentColor" aria-hidden focusable="false">
        <path fillRule="evenodd" clipRule="evenodd" d={LOGO_SYMBOL} />
      </svg>
      <span className="app-wordmark">NitroBlitz</span>
    </>
  );
}
