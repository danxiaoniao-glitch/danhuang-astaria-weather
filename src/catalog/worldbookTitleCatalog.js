// Strip workshop labels only for matching. Preserve the original title for round trips.
function worldbookDlcTitle(title) {
  return String(title || '').trim().replace(/^(?:\[[^\[\]\r\n]+\][^\S\r\n]*)*?(?=\[DLC\])/u, '');
}

function readWorldbookRowTitle(row) {
  const comment = String(row?.comment ?? '').trim();
  const name = String(row?.name ?? '').trim();
  if (!comment || !name || worldbookDlcTitle(comment).startsWith('[DLC]')) return comment || name;
  return worldbookDlcTitle(name).startsWith('[DLC]') ? name : comment;
}

function isStructuredWorldbookTitle(title) {
  const text = String(title || '').trim();
  return worldbookDlcTitle(text).startsWith('[DLC]')
    || /^(?:\[(?!DLC\])[^\[\]\r\n]+\][^\S\r\n]*)*?\[(?:现象|物候|魔物)\]/u.test(text);
}

module.exports = { worldbookDlcTitle, readWorldbookRowTitle, isStructuredWorldbookTitle };
