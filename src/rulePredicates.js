'use strict';

const { RULE_PREDICATE_OPERATORS } = require('./catalog/xsmLexiconCatalog');

// Shared, domain-neutral rule predicates. Domain-specific vocabulary stays in
// the owning engine; these helpers only evaluate already-normalized values.
function rulePredicatesNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function rulePredicatesArray(value) {
  return Array.isArray(value) ? value : value == null ? [] : [value];
}

function matchMonthSet(month, allowed, excluded) {
  const current = rulePredicatesNumber(month);
  if (current == null) return false;
  const allow = rulePredicatesArray(allowed).map(Number).filter(Number.isFinite);
  const deny = rulePredicatesArray(excluded).map(Number).filter(Number.isFinite);
  if (deny.includes(current)) return false;
  return allow.length === 0 || allow.includes(current);
}

function matchPeriodSet(periodId, allowed, options = {}) {
  const current = String(periodId ?? '');
  const periods = rulePredicatesArray(allowed).map(value => String(value)).filter(Boolean);
  if (!periods.length) return true;
  if (periods.includes('all')) return true;
  if (periods.includes(current)) return true;
  return options.eternalNight === true && periods.includes('night');
}

function matchClosedRange(value, range, fallback = true) {
  if (!Array.isArray(range) || range.length !== 2) return fallback;
  const current = rulePredicatesNumber(value);
  const min = rulePredicatesNumber(range[0]);
  const max = rulePredicatesNumber(range[1]);
  if (current == null || min == null || max == null) return fallback;
  return current >= Math.min(min, max) && current <= Math.max(min, max);
}

function matchAllClosedRanges(values, ranges, fallback = true) {
  if (!values || typeof values !== 'object' || !ranges || typeof ranges !== 'object') return fallback;
  return Object.entries(ranges).every(([key, range]) => matchClosedRange(values[key], range, fallback));
}

function matchSkyRequirement(sky, requirement, options = {}) {
  if (requirement == null || requirement === '' || requirement === 'any') return true;
  const actual = String(sky ?? '').trim();
  const wanted = rulePredicatesArray(requirement).map(value => String(value).trim()).filter(Boolean);
  if (!wanted.length) return true;
  const negative = wanted.filter(value => value.startsWith('!')).map(value => value.slice(1));
  if (negative.some(value => actual === value || options.aliases?.[actual] === value)) return false;
  const positive = wanted.filter(value => !value.startsWith('!'));
  if (!positive.length) return true;
  return positive.some(value => actual === value || options.aliases?.[actual] === value);
}

function matchRuleWindow({ month, months, excludedMonths, periodId, periods, eternalNight, ranges, values, sky, skyRequirement, skyAliases } = {}) {
  return matchMonthSet(month, months, excludedMonths)
    && matchPeriodSet(periodId, periods, { eternalNight })
    && matchAllClosedRanges(values, ranges, true)
    && matchSkyRequirement(sky, skyRequirement, { aliases: skyAliases });
}

module.exports = {
  RULE_PREDICATE_OPERATORS,
  matchMonthSet,
  matchPeriodSet,
  matchClosedRange,
  matchAllClosedRanges,
  matchSkyRequirement,
  matchRuleWindow
};
