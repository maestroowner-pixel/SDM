// Compact CV: a first application to a crewing agency in 2–3 pages. No colour
// bands, icons or empty space — a short header, one row per contract, one row
// per document. Columns nobody filled in are left out, so a bulk carrier
// officer gets no DP or TEU column and an offshore one no DWT.
// Kept identical in the mobile app and SDM Web (utils/cvCompact.ts in both).
import { formatDate } from './helpers';
import { t } from './i18n';
import { contractSpan, esc, positionOf, seaSummary, shortSpan, vesselTypeOf } from './cvSeaService';

export interface CompactCvContext {
  personal: any;
  education?: any;
  isPremium: boolean;
  fullName: string;
  positionLine?: string;
  vesselTypeLine?: string;
  rateLabel: string;
  dayRateLine?: string;
  phones: string;
  sortedSeaService: any[];
  sortedDocuments: any[];
  accent?: string;
  font?: string;
  showPhoto?: boolean;
  showSummary?: boolean;
  hasColumn?: (id: string) => boolean;
}

const str = (v: any): string => String(v ?? '').trim();
const dash = (v: string) => (v && v !== '-' ? v : '');

// «Label: value» pairs joined by a dot; empty values drop out.
const pairs = (list: [string, string][]): string => list
  .filter(([, v]) => !!str(v))
  .map(([k, v]) => `<span class="k">${esc(k)}:</span> ${esc(v)}`)
  .join('<span class="dot"> · </span>');

export const buildCompactCvHtml = (c: CompactCvContext): string => {
  const accent = c.accent || '#1f3a5f';
  const font = c.font || 'Arial, Helvetica, sans-serif';
  const has = c.hasColumn || (() => true);
  const p = c.personal || {};

  // ── Header ───────────────────────────────────────────────────────────────
  const place = [str(p.city), str(p.country)].filter(Boolean).join(', ');
  const visas = [
    [t('personal.fields.usaVisa'), str(p.visaUSA)],
    [t('personal.fields.schengenVisa'), str(p.visaSchengen)],
    [t('personal.fields.australiaVisa'), str(p.visaAustralia)],
  ] as [string, string][];
  const english = str(c.education?.englishLevel);
  const lines = [
    pairs([
      [t('personal.fields.dateOfBirth'), p.birthDate ? formatDate(p.birthDate) : ''],
      [t('personal.fields.placeOfBirth'), str(p.birthPlace)],
      [t('personal.fields.nationality'), str(p.nationality)],
    ]),
    pairs([
      [t('personal.fields.phone'), c.phones],
      [t('personal.fields.email'), str(p.email)],
      [t('personal.fields.city'), place],
      [t('personal.fields.nearestAirport'), str(p.nearestAirport)],
    ]),
    pairs([
      [t('personal.fields.availabilityDate'), p.availabilityDate ? formatDate(p.availabilityDate) : ''],
      [t('personal.fields.vesselType'), dash(str(c.vesselTypeLine))],
      [c.rateLabel, dash(str(c.dayRateLine))],
      ['English', english],
    ]),
    pairs(visas),
  ].filter(Boolean);
  const photo = c.showPhoto !== false && p.photo
    ? `<img class="photo" src="${p.photo}" alt="" />` : '';

  // ── Sea service ──────────────────────────────────────────────────────────
  const sea = c.sortedSeaService;
  let seaHtml = '';
  if (sea.length) {
    // Only columns somebody filled in, and only those not switched off.
    const col = (id: string, pick: (s: any) => string) =>
      has(id) && sea.some(s => !!pick(s)) ? pick : null;
    type Col = { head: string; pick: ((s: any) => string) | null; cls?: string };
    const cols = ([
      { head: t('cv.table.vessel'), pick: (s: any) => str(s.vesselName), cls: 'b' },
      { head: t('cv.table.type'), pick: col('vesselType', vesselTypeOf) },
      { head: t('seaService.form.flag'), pick: col('flag', s => str(s.flag)) },
      { head: t('seaService.form.grt'), pick: col('grossTonnage', s => str(s.grossTonnage)) },
      { head: t('seaService.form.dwt'), pick: col('dwt', s => str(s.dwt)) },
      { head: t('cv.table.teu'), pick: col('teu', s => str(s.teu)) },
      { head: t('seaService.form.dpClass'), pick: col('dp', s => str(s.dpClass)) },
      { head: t('cv.table.position'), pick: positionOf, cls: 'b' },
      { head: t('cv.table.company'), pick: col('company', s => str(s.company)) },
    ] as Col[]).filter((x): x is Col & { pick: (s: any) => string } => !!x.pick);

    const sum = seaSummary(sea);
    const ranks = c.showSummary !== false ? sum.byRank.map(r => `${esc(r.label)} ${esc(r.text)}`).join(', ') : '';
    const summary = `<div class="sum">${sum.total ? `<b>${esc(t('seaService.totalTime'))}: ${esc(sum.total)}</b> · ` : ''}${sea.length} ${esc(t('cv.table.contracts'))}${ranks ? ` · ${ranks}` : ''}</div>`;

    const rows = sea.map(s => {
      const dur = shortSpan(contractSpan(s));
      const off = s.signOff ? formatDate(s.signOff) : '…';
      return `<tr>
        <td class="nw">${formatDate(s.signOn)} – ${off}${dur ? `<div class="dur">${esc(dur)}</div>` : ''}</td>
        ${cols.map(x => `<td${x.cls ? ` class="${x.cls}"` : ''}>${esc(x.pick(s)) || '–'}</td>`).join('')}
      </tr>`;
    }).join('');

    seaHtml = `
      <h2>${esc(t('cv.sections.seaService'))}</h2>
      ${summary}
      <table>
        <thead><tr><th>${esc(t('cv.table.period'))}</th>${cols.map(x => `<th>${esc(x.head)}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  // ── Documents ────────────────────────────────────────────────────────────
  const docs = c.sortedDocuments;
  let docsHtml = '';
  if (docs.length) {
    const showNo = c.isPremium && has('docNumber');
    const showIssue = c.isPremium && has('docIssueDate');
    const showExp = c.isPremium && has('docExpiryDate');
    const rows = docs.map(d => `<tr>
      <td>${esc(d.name)}</td>
      ${showNo ? `<td class="nw">${esc(d.number) || '–'}</td>` : ''}
      ${showIssue ? `<td class="nw">${d.issueDate ? formatDate(d.issueDate) : '–'}</td>` : ''}
      ${showExp ? `<td class="nw">${d.noExpiryDate ? esc(t('documents.noExpiry')) : (d.expiryDate ? formatDate(d.expiryDate) : '–')}</td>` : ''}
    </tr>`).join('');
    docsHtml = `
      <h2>${esc(t('cv.sections.documents'))}</h2>
      <table>
        <thead><tr>
          <th>${esc(t('cv.table.document'))}</th>
          ${showNo ? `<th>${esc(t('cv.table.number'))}</th>` : ''}
          ${showIssue ? `<th>${esc(t('cv.table.issueDate'))}</th>` : ''}
          ${showExp ? `<th>${esc(t('cv.table.expiryDate'))}</th>` : ''}
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${c.isPremium ? '' : `<div class="note">Full document details available in Unlimited version</div>`}`;
  }

  // ── Education ────────────────────────────────────────────────────────────
  const e = c.education || {};
  const eduLines = [
    pairs([
      [t('education.fields.institution'), str(e.institution)],
      [t('education.fields.degree'), str(e.degree)],
      [t('education.fields.specialization'), str(e.specialization)],
      [t('education.fields.graduationYear'), str(e.graduationYear)],
    ]),
    pairs([
      [t('education.fields.languages'), str(e.languages)],
      [t('education.fields.additionalSkills'), str(e.additionalSkills)],
    ]),
  ].filter(Boolean);
  const eduHtml = eduLines.length
    ? `<h2>${esc(t('cv.sections.education'))}</h2>${eduLines.map(l => `<div class="line">${l}</div>`).join('')}` : '';

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
  @page { size: A4; margin: 12mm 12mm 12mm 12mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: ${font}; color: #222; font-size: 9.5px; line-height: 1.35; }
  .head { display: flex; justify-content: space-between; gap: 12px; padding-bottom: 6px; border-bottom: 1.5px solid ${accent}; margin-bottom: 8px; }
  h1 { font-size: 17px; color: ${accent}; letter-spacing: 0.2px; }
  .pos { font-size: 11px; font-weight: bold; margin: 1px 0 4px; }
  .line { margin-top: 1.5px; }
  .k { color: #666; }
  .dot { color: #aaa; }
  .photo { width: 22mm; height: 28mm; object-fit: cover; border: 1px solid #ccc; flex-shrink: 0; }
  h2 { font-size: 10.5px; color: ${accent}; text-transform: uppercase; letter-spacing: 0.4px; margin: 9px 0 3px; border-bottom: 0.5px solid #ccc; padding-bottom: 1px; page-break-after: avoid; }
  .sum { margin: 2px 0 4px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; font-size: 8.5px; color: #555; font-weight: bold; border-bottom: 1px solid #999; padding: 2px 4px; }
  td { border-bottom: 0.5px solid #ddd; padding: 2px 4px; vertical-align: top; font-size: 9px; }
  tr { page-break-inside: avoid; }
  thead { display: table-header-group; }
  .b { font-weight: bold; }
  .nw { white-space: nowrap; }
  .dur { color: #777; font-size: 8px; }
  .note { color: #b00; font-size: 8.5px; margin-top: 3px; }
  .foot { margin-top: 10px; color: #999; font-size: 7.5px; text-align: right; }
</style></head><body>
  <div class="head">
    <div>
      <h1>${esc(c.fullName)}</h1>
      ${c.positionLine ? `<div class="pos">${esc(c.positionLine)}</div>` : ''}
      ${lines.map(l => `<div class="line">${l}</div>`).join('')}
    </div>
    ${photo}
  </div>
  ${seaHtml}
  ${docsHtml}
  ${eduHtml}
  <div class="foot">Seafarer Documents Manager · sdm.kuka-soft.com</div>
</body></html>`;
};
