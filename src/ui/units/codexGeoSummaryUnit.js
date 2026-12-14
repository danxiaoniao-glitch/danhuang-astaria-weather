const { esc } = require('../host/domUtils');

function codexGeoCleanList(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of arr) {
    const val = String(raw == null ? '' : raw).trim();
    if (!val || /^(?:无|none|null|undefined|-|—)$/i.test(val)) continue;
    if (!seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

function codexGeoSummarizeList(list, maxCount = 2) {
  if (!Array.isArray(list) || !list.length) return '';
  if (list.length <= maxCount) return list.join('、');
  return `${list.slice(0, maxCount).join('、')}等 ${list.length} 处`;
}

function codexGeoRenderFoldedBlock(cfg = {}) {
  const regions = codexGeoCleanList(cfg.regions);
  const subRegions = codexGeoCleanList(cfg.subRegions);
  const places = codexGeoCleanList(cfg.places);
  const biomes = codexGeoCleanList(cfg.biomes);

  if (!regions.length && !subRegions.length && !places.length && !biomes.length) {
    return '';
  }

  const hasFullContinent = regions.some(r => /^全大陆/.test(r))
    || Boolean(cfg.unrestricted)
    || regions.length >= 13;

  const summaryPrefix = String(cfg.summaryPrefix || '分布范围');
  const summaryTitle = String(cfg.summaryTitle || '展开完整分布范围');
  const summarySegments = [];

  if (hasFullContinent) {
    const highlightTerms = places.length
      ? codexGeoSummarizeList(places, 2)
      : (subRegions.length ? codexGeoSummarizeList(subRegions, 2) : '');
    summarySegments.push(highlightTerms ? `${summaryPrefix}：全大陆（重点：${highlightTerms}）` : `${summaryPrefix}：全大陆广域`);
  } else {
    const regText = regions.length ? codexGeoSummarizeList(regions, 3) : '';
    const subText = subRegions.length ? codexGeoSummarizeList(subRegions, 2) : '';
    const placeText = places.length ? codexGeoSummarizeList(places, 2) : '';
    const geoLead = [regText, subText, placeText].filter(Boolean).join(' · ');
    if (geoLead) summarySegments.push(`${summaryPrefix}：${geoLead}`);
  }
  if (biomes.length) {
    summarySegments.push(`地貌：${codexGeoSummarizeList(biomes, 3)}`);
  }

  const summaryLine = summarySegments.join(' · ') || `${summaryPrefix}：详见展开项`;

  const countParts = [];
  if (regions.length) countParts.push(`大区 ${regions.length}`);
  if (subRegions.length) countParts.push(`子区 ${subRegions.length}`);
  if (places.length) countParts.push(`城市/区域 ${places.length}`);
  if (biomes.length) countParts.push(`地貌 ${biomes.length}`);
  const countBadgeText = countParts.length ? `（${countParts.join(' · ')}）` : '';

  const rowAttr = cfg.rowAttrPrefix || 'data-aw-geo-row';
  const detailRows = [];
  if (regions.length) {
    detailRows.push(`<div class="aw-lore-tr" ${rowAttr}="regions"><span class="aw-lore-k">出现大区</span><span class="aw-lore-v">${esc(regions.join('、'))}</span></div>`);
  }
  if (subRegions.length) {
    detailRows.push(`<div class="aw-lore-tr" ${rowAttr}="subRegions"><span class="aw-lore-k">出现子区</span><span class="aw-lore-v">${esc(subRegions.join('、'))}</span></div>`);
  }
  if (places.length) {
    detailRows.push(`<div class="aw-lore-tr" ${rowAttr}="places"><span class="aw-lore-k">出现城市/区域</span><span class="aw-lore-v">${esc(places.join('、'))}</span></div>`);
  }
  if (biomes.length) {
    detailRows.push(`<div class="aw-lore-tr" ${rowAttr}="biomes"><span class="aw-lore-k">出现地貌</span><span class="aw-lore-v">${esc(biomes.join('、'))}</span></div>`);
  }

  const wrapClass = cfg.wrapClass || 'aw-geo-wrap';
  const wrapAttrs = cfg.wrapAttrs ? ` ${cfg.wrapAttrs}` : '';
  const compactClass = cfg.compactClass || 'aw-resource-compact-summary';
  const compactAttrs = cfg.compactAttrs ? ` ${cfg.compactAttrs}` : '';
  const detailsClass = cfg.detailsClass || 'aw-lore-details aw-resource-geo-details';
  const detailsAttrs = cfg.detailsAttrs ? ` ${cfg.detailsAttrs}` : '';
  const summaryClass = cfg.summaryClass || 'aw-resource-geo-summary';
  const tableClass = cfg.tableClass || 'aw-lore-table';

  return `<div class="${wrapClass}"${wrapAttrs}>
    <div class="${compactClass}"${compactAttrs}>${esc(summaryLine)}</div>
    <details class="${detailsClass}"${detailsAttrs}>
      <summary class="${summaryClass}"><span class="aw-resource-geo-summary-title">${esc(summaryTitle)}${esc(countBadgeText)}</span></summary>
      <div class="${tableClass}">
        ${detailRows.join('')}
      </div>
    </details>
  </div>`;
}

module.exports = {
  codexGeoCleanList,
  codexGeoSummarizeList,
  codexGeoRenderFoldedBlock
};
