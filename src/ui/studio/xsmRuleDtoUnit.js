function xsmRuleDtoOwn(value, key) {
  return Boolean(value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, key));
}

function xsmRuleDtoMerge(...layers) {
  const clone = value => Array.isArray(value) ? value.map(clone) : value && typeof value === 'object' ? xsmRuleDtoMerge(value) : value;
  const out = {};
  for (const layer of layers) {
    for (const [key, value] of Object.entries(layer || {})) {
      if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = value && typeof value === 'object' && !Array.isArray(value) ? xsmRuleDtoMerge(out[key], value) : clone(value);
    }
  }
  return out;
}

function xsmRuleDtoGet(value, path) {
  return (Array.isArray(path) ? path : String(path || '').split('.')).reduce((current, key) => xsmRuleDtoOwn(current, key) ? current[key] : undefined, value);
}

function xsmRuleDtoSet(value, path, next) {
  const keys = Array.isArray(path) ? path : String(path || '').split('.');
  if (!keys.length || !value || typeof value !== 'object') return value;
  for (const key of keys.slice(0, -1)) {
    if (!key || ['__proto__', 'constructor', 'prototype'].includes(key)) return value;
    if (!value[key] || typeof value[key] !== 'object' || Array.isArray(value[key])) value[key] = {};
    value = value[key];
  }
  const last = keys[keys.length - 1];
  if (last && !['__proto__', 'constructor', 'prototype'].includes(last)) value[last] = next;
  return value;
}

function xsmRuleDtoEqual(left, right) {
  return left === right || Boolean(left && right && typeof left === 'object' && typeof right === 'object'
    && Array.isArray(left) === Array.isArray(right)
    && Object.keys(left).length === Object.keys(right).length
    && Object.keys(left).every(key => xsmRuleDtoOwn(right, key) && xsmRuleDtoEqual(left[key], right[key])));
}

function xsmRuleDtoPath(path) {
  return Array.isArray(path) ? path : String(path || '').split('.').filter(Boolean);
}

module.exports = { xsmRuleDtoOwn, xsmRuleDtoMerge, xsmRuleDtoGet, xsmRuleDtoSet, xsmRuleDtoEqual, xsmRuleDtoPath };
