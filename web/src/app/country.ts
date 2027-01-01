/** Códigos da FIFA, como vêm da carreira, para os da ISO, que o navegador sabe dizer em cada idioma. */
const ISO: Record<string, string> = Object.fromEntries(('ALB:AL ALG:DZ ANG:AO ARG:AR ARM:AM ARU:AW AUS:AU AUT:AT AZE:AZ BEL:BE BEN:BJ BFA:BF BIH:BA BLR:BY BRA:BR BUL:BG CAN:CA CHI:CL CHN:CN CIV:CI CMR:CM COD:CD COL:CO CPV:CV CRC:CR CRO:HR CTA:CF CUW:CW CYP:CY CZE:CZ DEN:DK DOM:DO '
  + 'ECU:EC EGY:EG EQG:GQ ESP:ES FIN:FI FRA:FR GAB:GA GAM:GM GEO:GE GER:DE GHA:GH GNB:GW GRE:GR GUI:GN HAI:HT HKG:HK HUN:HU IND:IN IRL:IE IRN:IR IRQ:IQ ISL:IS ISR:IL ITA:IT JAM:JM JOR:JO JPN:JP KAZ:KZ KOR:KR KOS:XK KVX:XK KSA:SA LTU:LT LVA:LV MAR:MA MAS:MY MDA:MD MEX:MX MKD:MK MLI:ML MLT:MT '
  + 'MNE:ME MOZ:MZ MTQ:MQ NED:NL NGA:NG NOR:NO NZL:NZ PAR:PY PER:PE POL:PL POR:PT QAT:QA ROU:RO RUS:RU SEN:SN SRB:RS SUI:CH SUR:SR SVK:SK SVN:SI SWE:SE THA:TH TUN:TN TUR:TR UAE:AE UKR:UA URU:UY USA:US UZB:UZ VEN:VE VIE:VN ZAM:ZM '
  + 'AFG:AF AIA:AI AND:AD ATG:AG BAH:BS BAN:BD BDI:BI BER:BM BHR:BH BHU:BT BLZ:BZ BOL:BO BOT:BW BRB:BB BRU:BN CAM:KH CAY:KY CGO:CG CHA:TD COK:CK COM:KM CUB:CU DJI:DJ DMA:DM EST:EE ETH:ET FIJ:FJ FRO:FO GIB:GI GRN:GD GUA:GT GUM:GU GUY:GY HON:HN IDN:ID KEN:KE KGZ:KG KUW:KW LAO:LA LBN:LB LBR:LR LBY:LY LCA:LC LES:LS LUX:LU MAC:MO MAD:MG MDV:MV '
  + 'MNG:MN MRI:MU MTN:MR MWI:MW MYA:MM NAM:NA NCA:NI NCL:NC NEP:NP NIG:NE OMA:OM PAN:PA PHI:PH PLE:PS PNG:PG PUR:PR RSA:ZA RWA:RW SAM:WS SDN:SD SEY:SC SGP:SG SKN:KN SLE:SL SLV:SV SMR:SM SOL:SB SOM:SO SRI:LK SSD:SS STP:ST SWZ:SZ SYR:SY TAH:PF TAN:TZ TCA:TC TJK:TJ TKM:TM TLS:TL TOG:TG TPE:TW TRI:TT UGA:UG VAN:VU VGB:VG VIN:VC YEM:YE ZIM:ZW').split(' ').map((x) => x.split(':') as [string, string]));
/** Jogam futebol por conta própria, mas não são países para a ISO. */
const HOME: Record<string, Record<string, string>> = {
  'pt-BR': { ENG: 'Inglaterra', SCO: 'Escócia', WAL: 'País de Gales', NIR: 'Irlanda do Norte' },
  en: { ENG: 'England', SCO: 'Scotland', WAL: 'Wales', NIR: 'Northern Ireland' },
  es: { ENG: 'Inglaterra', SCO: 'Escocia', WAL: 'Gales', NIR: 'Irlanda del Norte' },
};
/** Nome do país no idioma da tela; código desconhecido fica como veio. */
export function countryName(code: string, locale: string): string {
  const home = HOME[locale]?.[code];
  if (home) return home;
  const iso = ISO[code];
  return (iso && new Intl.DisplayNames(locale, { type: 'region' }).of(iso)) || code;
}

const CONTINENT: Record<string, string> = {
  europe: 'AND ARM AUT AZE BEL BIH BLR BUL CRO CYP CZE DEN EST FIN FRO GEO GRE HUN IRL ISL ISR KAZ KOS LUX LVA MDA MKD MNE NIR POL ROU RUS SCO SRB SUI SVK SVN TUR UKR',
  africa: 'ALG ANG BDI BEN BFA CIV CPV EGY ETH GAB GAM GUI KEN LBR MLI MWI NIG SEN SEY SLE SSD SWZ TAN TOG TUN UGA ZAM',
  asia: 'BHR CAM CHN HKG IDN IND IRN JOR JPN KSA KUW LBN MAC MNG OMA QAT THA TJK TLS',
  america: 'CAN JAM MEX',
};
/** Continente do país, pela sigla da FIFA, para agrupar as listas; o que faltar aqui cai em "outros". */
export const continentOf = (code: string): string => Object.keys(CONTINENT).find((k) => CONTINENT[k]!.split(' ').includes(code)) ?? 'other';
