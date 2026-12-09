const test = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createInjectionRegistry } = require('../src/injectionRegistry');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createTurnRuntime } = require('../src/turnCoordinator');
const { createEnvironmentExtensionRegistry } = require('../src/envKernel');
const { createPhenologyExtensions } = require('../src/phenology');
const { createChatVarVault } = require('../src/storageAdapter');
const { createHostReaders } = require('../src/hostResolver');

function fixture(ui = {}) {
  const domains = createDomainRegistry(), injection = createInjectionRegistry(domains);
  const store = new Map(), pools = createPoolCodexService(domains, { getItem:k=>store.get(k), setItem:(k,v)=>store.set(k,v) });
  const h = { AstariaWeather: { isReady:true, ui }, getVariables:()=>({}) }, chatVars = createChatVarVault(h);
  const runtime = createTurnRuntime({h, STATE:{creature:{entries:[]}}, domains, injection, pools, coordinator:{}, chatVars,
    readers:createHostReaders(h), prefsStore:{get:()=>false,snapshot:()=>({})}, environmentExtensions:createEnvironmentExtensionRegistry(),
    phenologyExtensions:createPhenologyExtensions(), isActive:()=>true, deferRuntimeAttachment:true});
  return {api:runtime.astariaApi, domains, pools, injection};
}
const extension = { id:'custom_owner', evaluate:()=>({}), defaultEnabled:false,
  injectionSlot:{entryName:'owner',renderPrompt:()=>''}, authoring:{entryPrefix:'owner'} };
test('runtime validates graph before removing derived adapters and slots; pool honors descriptor default', () => {
  const {api, domains, pools, injection} = fixture();
  api.domains.register(extension);
  api.domains.register({id:'custom_client', consumes:[extension.id], evaluate:()=>({})});
  assert.equal(pools.getPoolPolicy(extension.id).enabled,false);
  pools.patchPolicy(extension.id,{enabled:true});
  assert.equal(pools.getPoolPolicy(extension.id).enabled,true);
  assert.throws(()=>api.domains.unregister(extension.id),/dependency/i);
  assert.equal(api.authoring.getDomainMeta(extension.id).entryPrefix,'owner');
  assert.ok(injection.listSlots().some(slot=>slot.domainId===extension.id));
  assert.equal(api.domains.unregister('custom_client'),true);
  assert.equal(api.domains.unregister(extension.id),true);
  assert.equal(domains.getDescriptor(extension.id),undefined);
  assert.throws(()=>api.authoring.getDomainMeta(extension.id));
  assert.ok(!injection.listSlots().some(slot=>slot.domainId===extension.id));
});
test('failed UI attachment rolls back the domain and the already-installed authoring and injection handles', () => {
  const {api, domains, injection}=fixture({registerCodexPage(){throw Error('attachment failed');}});
  assert.throws(()=>api.domains.register({...extension,codexPage:{id:'page'}}),/attachment failed/);
  assert.equal(domains.getDescriptor(extension.id),undefined);
  assert.equal(api.domains.getExtensionStatus(extension.id).status,'failed');
  assert.ok(!injection.listSlots().some(slot=>slot.domainId===extension.id));
  assert.throws(()=>api.authoring.getDomainMeta(extension.id));
});
