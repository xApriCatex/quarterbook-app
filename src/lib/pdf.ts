// Browser preview: the year-end page opens in a new window and the browser's print dialog saves it as a PDF.
export async function sharePdf(html: string, _name: string, recheck: () => void = () => {}) {
  recheck();
  const w = typeof window !== 'undefined' ? window.open('', '_blank') : null;
  if (!w) throw new Error('The browser blocked the new window. Allow pop-ups for this page and try again.');
  w.document.write(html);
  w.document.close();
  w.focus();
  w.print();
}
