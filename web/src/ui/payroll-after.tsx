import { useUi } from '../app/context.tsx';
import { useQuery } from '../app/data.ts';
import { WORLD_REFRESH } from '../app/me.tsx';

/**
 * Como a folha fica se o negócio fechar, antes de enviar a proposta. A conta é a que o servidor faz para recusar:
 * só um aumento pode estourar o limite. Quem não vê os contratos do clube não vê nada.
 */
export function PayrollAfter({ clubId, oldWage, newWage }: { clubId: string; oldWage: string; newWage: string | null }) {
  const { i18n } = useUi();
  const { t } = i18n;
  const data = useQuery('getClubContracts', { params: { clubId } }, WORLD_REFRESH).data;
  if (!data || !newWage) return null;
  const now = BigInt(data.wagesCentsMonth), after = now - BigInt(oldWage) + BigInt(newWage), limit = BigInt(data.wagesLimitCentsMonth);
  const over = after > limit && BigInt(newWage) > BigInt(oldWage);
  return (
    <p className={over ? 'payroll-after out' : 'payroll-after'} role="status">
      <strong>{t('payroll.after', { after: i18n.money(String(after)), now: i18n.money(String(now)) })}</strong>
      <span>{over ? t('payroll.blocked', { over: i18n.money(String(after - limit)), limit: i18n.money(String(limit)) })
        : after > limit ? t('payroll.stillOver', { limit: i18n.money(String(limit)) }) : t('payroll.fits', { room: i18n.money(String(limit - after)) })}</span>
    </p>
  );
}
