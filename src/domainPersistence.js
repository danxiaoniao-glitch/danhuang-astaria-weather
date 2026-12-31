// Shared persistence profiles for manifest domains and resource journals.
const AUTHORING_PERSISTENCE_PROFILES = Object.freeze(['stateless','picked','seen','echo']);
function authoringPersistenceProfile(value, fallback = 'stateless') {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value.profile : value;
  const profile = raw == null ? fallback : String(raw);
  if (!AUTHORING_PERSISTENCE_PROFILES.includes(profile)) throw new TypeError(`Unsupported persistence profile: ${profile}`);
  return profile;
}
function createW3ResourcePersistence(domain, profile = 'seen') {
  if (!['material','plant'].includes(domain)) throw new TypeError('Resource persistence domain must be material or plant');
  profile = authoringPersistenceProfile(profile, 'seen');
  if (profile === 'stateless') return undefined;
  const key = profile === 'picked' ? 'picked' : profile === 'echo' ? 'echo' : 'seen';
  return {
    storageMode: 'namespaced', profile,
    initialState: { domain, [key]: [], records: [] },
    journalReducer(state, event) {
      const originFloor = Number.isSafeInteger(event?.originFloor) ? event.originFloor : event?.floor;
      if (!event || event.domain !== domain || !event.entryId || !Number.isSafeInteger(originFloor)) return state;
      const records = Array.isArray(state?.records) ? state.records : [];
      const row = { entryId:String(event.entryId), slot:Number.isSafeInteger(event.slot)?event.slot:null,
        siteKey:typeof event.siteKey==='string'?event.siteKey:null, originFloor };
      if (records.some(item => item.entryId === row.entryId && item.originFloor === row.originFloor)) return state;
      const current = Array.isArray(state?.[key]) ? state[key].map(item => typeof item === 'string' ? item : item?.entryId).filter(Boolean) : [];
      return { ...state, [key]: [...new Set([...current, row.entryId])], records: [...records, row] };
    }
  };
}

module.exports = { authoringPersistenceProfile, createW3ResourcePersistence };
