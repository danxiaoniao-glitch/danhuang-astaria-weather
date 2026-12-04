const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDomainRegistry } = require('../src/domainRegistry');
const { createTurnCoordinator } = require('../src/turnCoordinator');
const { createPoolCodexService } = require('../src/poolCodexService');
const { createSharedPrefsStore, createUiLayoutVault } = require('../src/storageAdapter');
const { computeWorldWeather } = require('../src/engine');

const w3ExtensionSnapshot = () => computeWorldWeather({seed:'w3-extension',worldTime:'488年9月15日 13:00',worldLocation:'渡鸦港'});
const w3ExtensionStorage = () => { const values=new Map(); return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}; };

test('a declared extension modifier affects its successor without opening the physical gate', () => {
  const domains=createDomainRegistry();
  domains.registerDomain({id:'source',evaluate:({envView})=>({before:envView.axes.mana}), modifierAxes:['axis.mana'],
    applyModifiers(result,{envView}) {
      assert.ok(Object.isFrozen(envView.axes));
      return {environmentPatch:{axes:{mana:99},ecology:{gateMode:'open',maxSize:'huge'}}};
    }});
  domains.registerDomain({id:'reader',consumes:['source'],evaluate:({envView,upstream})=>({mana:envView.axes.mana,gate:envView.ecology.gateMode,before:upstream.source.before})});
  const pools=createPoolCodexService(domains,w3ExtensionStorage());
  const runtime=createTurnCoordinator({domains,pools});
  const snapshot=w3ExtensionSnapshot();
  const out=runtime.evaluateDomains({msgId:1},snapshot.environment,[],{},snapshot);
  assert.equal(out.outputs.reader.mana,99);
  assert.equal(out.outputs.reader.gate,snapshot.environment.ecology.gateMode);
  assert.equal(out.outputs.reader.before,snapshot.environment.axes.mana);
  assert.equal(snapshot.environment.axes.mana,out.outputs.source.before);
});

test('frequency presets persist exactly and invalid patches do not replace preferences', () => {
  const storage=createUiLayoutVault(w3ExtensionStorage());
  const prefs=createSharedPrefsStore(storage,{});
  assert.equal(prefs.getTriggerFrequencyConfig().weatherFreqMult,1);
  prefs.setTriggerFrequencyConfig({preset:'rich'});
  assert.equal(createSharedPrefsStore(storage,{}).getTriggerFrequencyConfig().weatherFreqMult,1.35);
  assert.throws(()=>prefs.setTriggerFrequencyConfig({weatherFreqMult:NaN}));
  assert.equal(prefs.getTriggerFrequencyConfig().weatherFreqMult,1.35);
  assert.equal(prefs.setTriggerFrequencyConfig({weatherFreqMult:.16}).weatherFreqMult,.2);
});
