/** True when the page is opened with ?demo=1, the preview mode used for
 *  screenshots and for checking the build without a real file. */
export const isPreviewMode = () =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1';
