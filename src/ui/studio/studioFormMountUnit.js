const { renderSchemaFormHtml, bindSchemaFormEvents } = require('../units/schemaFormUnit');
const { studioBindFormatBarEvents, bindStudioWorldbookEvents } = require('./studioShared');

function studioBuildFormSectionHtml(cfg = {}) {
  const {
    fields = [],
    values = {},
    prefix = 'aw-studio',
    formatBarHtml = '',
    worldbookHtml = '',
    extraHtml = ''
  } = cfg;
  const formHtml = renderSchemaFormHtml(fields, values, { prefix });
  return `${formatBarHtml}${formHtml}${worldbookHtml}${extraHtml}`;
}

function studioBindFormSectionEvents(root, cfg = {}) {
  if (!root) return;
  const {
    fields = [],
    values = {},
    prefix = 'aw-studio',
    onChange,
    formatBar,
    worldbook
  } = cfg;
  bindSchemaFormEvents(root, fields, values, { prefix, onChange });
  if (formatBar) {
    studioBindFormatBarEvents(root, formatBar);
  }
  if (worldbook) {
    bindStudioWorldbookEvents(root, worldbook);
  }
}

module.exports = {
  studioBuildFormSectionHtml,
  studioBindFormSectionEvents
};
