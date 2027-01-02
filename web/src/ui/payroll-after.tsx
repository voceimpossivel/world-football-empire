import { useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';
import { payrollOver } from '../app/game.ts';
import { useMeans } from '../pages/transfers.tsx';

/**
 * Antes de enviar a proposta, um aviso só: se dá para assinar, como a folha fica, o teto da regra (o que impede) e o
 * que a receita sustenta (que só avisa). A conta do teto é a que o servidor faz para recusar: só um aumento estoura.
 * Quem não vê os contratos do clube não vê nada. Substitui o `PayrollWarning` onde for usado.
 */
export function PayrollAfter({ clubId, oldWage, newWage, fee, refused }: { clubId: string; oldWage: string; newWage: string | null; fee?: string | null; /** Ele já recusou este valor: o título não pode dizer que ele aceita. */ refused?: boolean }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const data = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH).data;
  const sustain = payrollOver(useMeans(clubId), newWage, oldWage, fee);
  if (!data || !newWage) return null;
  const now = BigInt(data.wagesCentsMonth), after = now - BigInt(oldWage) + BigInt(newWage), limit = BigInt(data.wagesLimitCentsMonth);
  const blocked = after > limit && BigInt(newWage) > BigInt(oldWage);
  const months = sustain?.months ?? 0, lasts = months === 0 ? 'none' : months === 1 ? 'one' : months > 60 ? 'long' : 'other';
  return (
    <div className={blocked ? 'payroll-after out' : 'payroll-after'} role="status">
      <strong>{t(blocked ? 'payroll.cannot' : refused ? 'payroll.fitsRefused' : 'payroll.can')}</strong>
      <span>{t('payroll.after', { after: i18n.money(String(after)), now: i18n.money(String(now)) })}</span>
      <span>{blocked ? t('payroll.blocked', { over: i18n.money(String(after - limit)), limit: i18n.money(String(limit)) })
        : after > limit ? t('payroll.stillOver', { limit: i18n.money(String(limit)) }) : t('payroll.fits', { limit: i18n.money(String(limit)), room: i18n.money(String(limit - after)) })}</span>
      {sustain && <span>{t('payroll.sustain', { value: i18n.money(sustain.excess) })} {t(`payroll.lasts.${lasts}`, { n: months })}</span>}
    </div>
  );
}
