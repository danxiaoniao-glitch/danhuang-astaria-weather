const { createAuthoringRegistry, readDomainManifests, createManifestDomain } = require('./authoringRegistry');
const { readWorldPackRegistry } = require('./worldPackConfig');
const { domainFrozenDto } = require('./domainRegistry');
const { readRecentSignalChat } = require('./dossierParser');

function createTurnExtensionService(options, { policyFor, scheduleNearDomainCleanup }) {
  const { h, STATE, domains, environmentExtensions, injection, isActive } = options;
  const { readChatSlice, getLatestMessageId } = options.readers;
  function getSignalContext(id) {
    const spec = domains.getDescriptor?.(id === 'plant' ? 'material' : id);
    const active = domains.activeDomains?.(provider => policyFor(provider.id).enabled) || [];
    const dependencies = new Set([...(spec?.consumes || []), ...(spec?.optionalConsumes || [])]);
    const upstream = Object.fromEntries(active.filter(provider => dependencies.has(provider.id))
      .map(provider => [provider.id, domains.getEvaluatedState(provider.id)]).filter(([, output]) => output != null));
    const exports = Object.fromEntries(active.filter(provider => Object.hasOwn(upstream, provider.id))
      .flatMap(provider => Object.entries(provider.signalExports || {}).map(([name, select]) =>
        [name, select({ output: upstream[provider.id], catalog: domains.getCatalog(provider.id) })])));
    return domainFrozenDto({ ...exports, upstream, recentChatText: readRecentSignalChat(readChatSlice(getLatestMessageId()),getLatestMessageId()) });
  }
  const authoring = createAuthoringRegistry({
    getSnap: () => STATE.lastSnapshot, getCatalog: domains.getCatalog, getSignalContext,
    isDomainAvailable: id => !domains.getDescriptor || Boolean(domains.getDescriptor(id))
  });
  const registrations = new Map(), manifestIds = new Map();
  let manifestCount = 0, removeSummarySlot;
  let worldPacksRegistry = readWorldPackRegistry([], new Map()).registry;
  const getWorldPacks = () => worldPacksRegistry;
  function clearCreatureProjection({ clearCatalog = false } = {}) {
    Object.assign(STATE.creature, { enabled: false, ...(clearCatalog && { entries: [] }), rows: [], companion: null,
      candidates: [], pickedId: null, revealedId: null, revealedIds: [], encountered: new Set(), unlocked: {},
      woken: [], fragmentLights: {}, promptText: '', poolSummary: null, cooldownActive: false,
      scene: null, events: [], distantEntry: null, worldAppearEntry: null, guaranteedRefs: [],
      playerTier: null, playerTierOverride: null, fragmentMode: 'peek' });
  }
  // Attach side effects only after graph validation; a rejected removal keeps them intact.
  domains.bindLifecycle?.(spec => {
    const cleanups = [];
    const dispose = () => { for (const fn of cleanups.splice(0).reverse()) fn(); };
    try {
      if (spec.environmentModifier) cleanups.push(environmentExtensions.registerEnvironmentModifier({ ...spec.environmentModifier, id: spec.id }));
      if (spec.authoring || spec.manifest) cleanups.push(authoring.registerAdapter(spec.id, spec.authoring || spec.manifest));
      if (spec.manifest && spec.manifest.mode !== 'codex_only') {
        if (!manifestCount) removeSummarySlot = injection.registerSummarySlot();
        manifestCount++;
        cleanups.push(() => { if (--manifestCount === 0) { removeSummarySlot(); removeSummarySlot = null; } });
      }
      return () => {
        dispose();
        if (['creature', 'material'].includes(spec.id)) void scheduleNearDomainCleanup(spec.id, spec).catch(() => {});
        if (spec.id === 'creature') clearCreatureProjection({ clearCatalog: true });
      };
    } catch (error) { dispose(); throw error; }
  });
  let extensionReady = Boolean(h.AstariaWeather?.isReady);
  let extensionReadyUnsubscribe = null;
  const extensionUiKinds = Object.freeze([
    ['codexPage', 'registerCodexPage', 'unregisterCodexPage'],
    ['hudApplet', 'registerHudApplet', 'unregisterHudApplet']
  ]);
  const extensionError = error => error?.message ? String(error.message) : String(error || 'Extension attachment failed');
  function extensionAttachment(record, kind, spec) {
    let attachment = record.attachments.find(item => item.kind === kind);
    if (!attachment) {
      attachment = {domainId:record.domainId,kind,spec,status:'pending',reason:null,dispose:null,token:record.token};
      record.attachments.push(attachment);
    }
    return attachment;
  }
  function disposeExtensionAttachment(attachment) {
    if (typeof attachment.dispose !== 'function') return;
    const dispose=attachment.dispose;
    attachment.dispose=null;
    try { dispose(); } catch (error) { attachment.reason=extensionError(error); }
  }
  function rollbackExtension(record, error) {
    const reason=extensionError(error);
    for (const attachment of [...record.attachments].reverse()) {
      disposeExtensionAttachment(attachment);
      if (attachment.status === 'attached' || attachment.status === 'pending') attachment.status='failed';
      attachment.reason=attachment.reason || `rolled back: ${reason}`;
    }
    if (domains.getDescriptor(record.domainId)) {
      try { domains.unregister(record.domainId); } catch (cleanupError) { record.cleanupErrors.push(extensionError(cleanupError)); }
    }
    record.status='failed';
    record.reason=reason;
  }
  function attachExtensionUi(record) {
    const ui=h.AstariaWeather?.ui;
    for (const [kind,reg,unreg] of extensionUiKinds) {
      const definition=record.spec[kind];
      if (!definition) continue;
      const attachment=extensionAttachment(record,kind,definition);
      if (attachment.status === 'attached' || attachment.status === 'unsupported') continue;
      if (!ui || typeof ui[reg] !== 'function') {
        if (!extensionReady) { attachment.status='pending'; attachment.reason=null; continue; }
        attachment.status='unsupported';
        attachment.reason=`Missing AstariaWeather.ui.${reg}`;
        continue;
      }
      try {
        ui[reg](definition);
        attachment.status='attached';
        attachment.reason=null;
        attachment.dispose=()=>ui[unreg]?.(definition.id);
      } catch (error) {
        attachment.status='failed';
        attachment.reason=extensionError(error);
        throw error;
      }
    }
  }
  function registerExtension(spec) {
    const id=spec?.id;
    if (domains.getDescriptor(id) || registrations.has(id) || ['extensions','phenomena'].includes(id)) throw Error('Reserved or duplicate domain ID');
    if (h.AstariaWeather?.isReady) extensionReady=true;
    const record={domainId:id,spec,token:{},status:'pending',reason:null,attachments:[],cleanupErrors:[]};
    registrations.set(id,record);
    try {
      domains.registerDomain(spec);
      attachExtensionUi(record);
      record.status=record.attachments.some(item=>item.status==='pending')?'pending':'attached';
    } catch (error) {
      rollbackExtension(record,error);
      throw error;
    }
  }
  function flushExtensions() {
    extensionReady=true;
    for (const record of registrations.values()) {
      if (record.status !== 'pending') continue;
      try {
        attachExtensionUi(record);
        record.status=record.attachments.some(item=>item.status==='pending')?'pending':'attached';
      } catch (error) { rollbackExtension(record,error); }
    }
    return domainFrozenDto([...registrations.values()].map(record=>({id:record.domainId,status:record.status,
      reason:record.reason,attachments:record.attachments.map(({domainId,kind,status,reason})=>({domainId,kind,status,reason}))})));
  }
  function getExtensionStatus(id) {
    const record=registrations.get(id);
    if (!record) return null;
    return domainFrozenDto({id:record.domainId,status:record.status,reason:record.reason,
      attachments:record.attachments.map(({domainId,kind,status,reason})=>({domainId,kind,status,reason}))});
  }
  function unregisterExtension(id){
    const record=registrations.get(id);
    if (!record) return domains.unregister(id);
    if (domains.getDescriptor(id)) domains.unregister(id);
    for (const attachment of [...record.attachments].reverse()) disposeExtensionAttachment(attachment);
    registrations.delete(id);
    return true;
  }
  function attachRuntime() {
    if (typeof h.AstariaWeather?.onReady === 'function') {
      extensionReadyUnsubscribe=h.AstariaWeather.onReady(()=>{ if (isActive?.() !== false) flushExtensions(); });
    }
    if (h.AstariaWeather?.isReady) flushExtensions();
    // The implicit location resolver should not query variables or rebuild polygons in helper hot paths.
  }
  function syncManifests(raw,options){
    const explicitDefs=readDomainManifests(raw,options?.manifestWarnings);
    const { registry, virtualManifests } = readWorldPackRegistry(raw, explicitDefs);
    worldPacksRegistry = registry;
    const defs = new Map(explicitDefs);
    for (const vm of virtualManifests) {
      if (!defs.has(vm.id)) defs.set(vm.id, vm);
    }
    const remove=[...manifestIds.keys()].filter(id=>!defs.has(id));
    const upsert=[];
    for(const [id,m] of defs) {
      if (!manifestIds.has(id) && domains.getDescriptor(id)) continue;
      if (manifestIds.get(id)!==JSON.stringify(m)) upsert.push(createManifestDomain(m));
    }
    domains.ingest(raw,options,{remove,upsert});
    for(const id of remove) manifestIds.delete(id);
    for(const {id,manifest} of upsert) manifestIds.set(id,JSON.stringify(manifest));
  }
  function releaseExtensions() {
    extensionReadyUnsubscribe?.();
    extensionReadyUnsubscribe = null;
  }
  return { authoring, clearCreatureProjection, registerExtension, unregisterExtension, flushExtensions,
    getExtensionStatus, attachRuntime, releaseExtensions, syncManifests, getWorldPacks };
}

module.exports = { createTurnExtensionService };
