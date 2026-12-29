let title = '', mark = '';
const show = () => { document.title = mark ? `(${mark}) ${title}` : title; };

/** O título da página e a marca que o precede têm donos diferentes; os dois passam por aqui. */
export const setTitle = (s: string): void => { title = s; show(); };
export const setMark = (s: string): void => { mark = s; show(); };
