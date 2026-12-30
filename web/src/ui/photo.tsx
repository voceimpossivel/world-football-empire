import { useEffect, useState } from 'react';
import { useUi } from '../app/context.tsx';

interface Entry { name: string; birth: string; file: string; author: string; license: string; licenseUrl?: string; year: number; source: string }

/** Foto de licença livre com crédito. As imagens não vêm com o jogo (`npm run photos` as baixa): sem o arquivo, nada aparece. */
export function PlayerPhoto({ name, birthDate }: { name: string; birthDate: string }) {
  const { i18n: { t } } = useUi();
  const [entry, setEntry] = useState<Entry>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    setEntry(undefined); setReady(false);
    import('../app/photos.json').then((m) => { if (live) setEntry((m.default as Entry[]).find((p) => p.name === name && p.birth === birthDate)); }, () => {});
    return () => { live = false; };
  }, [name, birthDate]);
  if (!entry) return null;
  return (
    <figure className="photo" hidden={!ready}>
      <img src={`/photos/${entry.file}`} alt={t('photo.alt', { name, year: entry.year })} onLoad={() => setReady(true)} onError={() => setEntry(undefined)} />
      <figcaption className="hint">
        {t('photo.by', { author: entry.author })}{' · '}
        {entry.licenseUrl ? <a href={entry.licenseUrl} target="_blank" rel="noreferrer">{entry.license}</a> : entry.license}{' · '}
        <a href={entry.source} target="_blank" rel="noreferrer">{t('photo.source')}</a>
      </figcaption>
    </figure>
  );
}
