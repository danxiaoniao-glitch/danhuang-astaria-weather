const { GEO_VESSEL_TERMS, GEO_COMPOUND_PLACE_SUFFIX, GEO_MACRO_POLITY_SUFFIX } = require('./catalog/geoCatalog');
const { BASE_REGIONS, REGIONS, REGION_BY_ID, SUBREGION_BY_ID, SANCTUARIES, LEGACY_GEO_REDIRECTS, LEGACY_REGION_TERMS, LEGACY_SUBREGION_REDIRECTS, LEGACY_SUBREGION_TERMS, installGeoRuntimeHooks } = require('./regions');

const EFF_GEO_PATCH_SCHEMA = 'astaria.geo-patch.v1';
const CUSTOM_LANDMARK_KEY = 'astaria_custom_landmarks';
const EFF_GEO_KINDS = Object.freeze({camp:['临时营地','campfire','delta',15],outpost:['据点/哨所','outpost','delta',25],town:['村镇/聚落','town','override',68],sanctuary:['庇护结界点','sanctuary','override',88],ruins:['遗迹/险地','ruins','delta',-12],dungeon:['秘境/巢穴','dungeon','delta',-22],marker:['纯地理标记','marker','inherit',0]});
const EFF_GEO_CLIMATES = Object.freeze({arid_desert:'arid_desert',storm_desert:'storm_desert',cold:'alpine_cold',temperate:'temperate_plain',rainforest:'rainforest',marine:'tropical_marine'});
const effGeoOwn = (obj, key) => Object.hasOwn(obj || {},key);
const effGeoCmp = (a,b) => a<b?-1:a>b?1:0;
const effGeoClamp = (n,a,b) => Math.max(a,Math.min(b,n));
const effGeoRecord = v => v && typeof v==='object' && (Object.getPrototypeOf(v)===Object.prototype || Object.getPrototypeOf(v)===null);
const effGeoUnique = a => [...new Set(a)];
const effGeoName = v => String(v??'').trim().normalize('NFKC').toLowerCase();
const effGeoSafeKey = k => !['__proto__','prototype','constructor'].includes(k);
const effGeoId = k => typeof k==='string' && /^[a-z0-9_-]+$/i.test(k) && effGeoSafeKey(k);
function effGeoError(code,path) { return Object.assign(new Error(`${code}: ${path}`),{code,path}); }
function effGeoFreeze(obj) { if (obj && typeof obj==='object' && !Object.isFrozen(obj)) { Object.values(obj).forEach(effGeoFreeze); Object.freeze(obj); } return obj; }
function effGeoCanonical(obj) {
  if (Array.isArray(obj)) return `[${obj.map(effGeoCanonical).join(',')}]`;
  if (effGeoRecord(obj)) return `{${Object.keys(obj).sort(effGeoCmp).map(k=>`${JSON.stringify(k)}:${effGeoCanonical(obj[k])}`).join(',')}}`;
  return JSON.stringify(obj);
}
function effGeoHash(s) {
  let hash=2166136261;
  const mix=byte=>{hash=Math.imul(hash^byte,16777619);};
  for(const char of s){
    const cp=char.codePointAt(0);
    if(cp<0x80)mix(cp);
    else if(cp<0x800){mix(0xc0|(cp>>6));mix(0x80|(cp&63));}
    else if(cp<0x10000){mix(0xe0|(cp>>12));mix(0x80|((cp>>6)&63));mix(0x80|(cp&63));}
    else{mix(0xf0|(cp>>18));mix(0x80|((cp>>12)&63));mix(0x80|((cp>>6)&63));mix(0x80|(cp&63));}
  }
  return (hash>>>0).toString(16).padStart(8,'0');
}
function effGeoValidateJson(v,path,seen=new Set()) {
  if (v===null || typeof v==='string' || typeof v==='boolean' || Number.isFinite(v)) return;
  if ((!effGeoRecord(v)&&!Array.isArray(v)) || seen.has(v)) throw effGeoError('INVALID_PATCH',path);
  seen.add(v);
  for(const [k,item] of Object.entries(v)) { if(!effGeoSafeKey(k)) throw effGeoError('INVALID_PATCH',`${path}.${k}`); effGeoValidateJson(item,`${path}.${k}`,seen); }
  seen.delete(v);
}
function effGeoWords(a) { return effGeoUnique(a.map(t=>t.trim()).filter(Boolean)); }
function effGeoBalancedParens(s) {
  let depth = 0;
  for (const ch of s) {
    if (ch === '（' || ch === '(') depth++;
    else if (ch === '）' || ch === ')') { if (--depth < 0) return false; }
  }
  return depth === 0;
}
function effGeoSplitWords(a) {
  const expanded = [];
  for (const raw of a) {
    const t = String(raw ?? '').trim();
    if (!t) continue;
    expanded.push(t);
    const paren = /^(.+?)[（(]([^（）()]+)[）)]$/.exec(t);
    if (paren) {
      const base = paren[1].trim();
      const inner = paren[2].trim();
      if ([...inner].length <= 1) {
        if (base && inner) expanded.push(`${base}${inner}`);
      } else {
        if ([...base].length >= 2) expanded.push(base);
        for (const sub of inner.split(/[\/／、｜|]/)) {
          const item = sub.trim();
          if ([...item].length >= 2 && effGeoBalancedParens(item)) expanded.push(item);
        }
      }
      continue;
    }
    for (const part of t.split(/[\/／、｜|]/)) {
      const item = part.trim();
      if ([...item].length >= 2 && effGeoBalancedParens(item)) expanded.push(item);
    }
  }
  return effGeoWords(expanded);
}
function effGeoExtraProps(v,path,code='INVALID_PATCH') {
  if(!effGeoRecord(v)||Object.keys(v).length>16||Object.entries(v).some(([k,x])=>!effGeoSafeKey(k)||!(typeof x==='string'||typeof x==='boolean'||Number.isFinite(x)))) throw effGeoError(code,path);
  return {...v};
}
function effGeoPolygonInfo(poly) {
  let s=0,x=0,y=0;
  for(let i=0;i<poly.length;i++){ const [a,b]=poly[i], [c,d]=poly[(i+1)%poly.length],cross=a*d-c*b;s+=cross;x+=(a+c)*cross;y+=(b+d)*cross; }
  return Math.abs(s)>1e-12 ? {centroid:[x/(3*s),y/(3*s)],area:Math.abs(s)/2} : null;
}
function effGeoPolygon(poly) {
  if(!Array.isArray(poly)||poly.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))) return null;
  const out=[];
  for(const pt of poly){const next=pt.map(v=>v<0.006?0:v>0.994?1:effGeoClamp(v,0,1)); if(!out.length||String(next)!==String(out.at(-1))) out.push(next);}
  if(out.length>1&&String(out[0])===String(out.at(-1))) out.pop();
  return new Set(out.map(String)).size>=3&&effGeoPolygonInfo(out)?out:null;
}
function effGeoNormalizeRows(rows,kind) {
  if (!effGeoRecord(rows)) throw effGeoError('INVALID_PATCH',kind);
  return Object.fromEntries(Object.entries(rows).map(([id,row])=>{
    const path=`${kind}.${id}`;
    if(!effGeoId(id)||!effGeoRecord(row)||(effGeoOwn(row,'id')&&row.id!==id)) throw effGeoError('INVALID_PATCH',path);
    const macro=kind==='macroPatches', out={};
    function field(k,ok,map=x=>x){ if(!effGeoOwn(row,k))return;if(!ok(row[k]))throw effGeoError('INVALID_PATCH',`${path}.${k}`);out[k]=map(row[k]); }
    for(const k of macro?['name','shortName']:['name','shortName','notes','origName']) field(k,v=>typeof v==='string',v=>v.trim());
    for(const k of macro?['redirectToSubRegion']:['regionId','origRegionId','redirectToSubRegion']) field(k,effGeoId);
    for(const k of macro?['keywords','scopedMacroKeywords']:['keywords','extraTextKeywords','scopedTextKeywords','excludedMarkers','excludedTextKeywords','tags','customTags']) field(k,v=>Array.isArray(v)&&v.every(x=>typeof x==='string'),effGeoWords);
    for(const k of macro?['disabled']:['deleted','isCustom','custom','sanctuary','fiveDayRainRule','ringHiddenOverride','whiteNightOverride']) field(k,v=>typeof v==='boolean');
    if(macro) for(const k of ['nx','ny'])field(k,Number.isFinite,v=>effGeoClamp(v,0,1));
    if(!macro){
      if(effGeoOwn(row,'polygon')) out.polygon=effGeoPolygon(row.polygon);
      field('axisDelta',effGeoRecord,v=>Object.fromEntries(['temp','moist','magic'].filter(k=>effGeoOwn(v,k)).map(k=>{if(!Number.isFinite(v[k]))throw effGeoError('INVALID_PATCH',`${path}.axisDelta.${k}`);return [k,effGeoClamp(v[k],-45,45)];})));
      field('climateTypeOverride',v=>v===null||effGeoOwn(EFF_GEO_CLIMATES,v));
      field('safetyBaseOverride',v=>v===null||Number.isFinite(v),v=>v===null?null:effGeoClamp(v,0,100));
      field('extraProps',effGeoRecord,v=>effGeoExtraProps(v,`${path}.extraProps`));
    }
    return [id,out];
  }));
}
function normalizeGeoPatchPayload(raw) {
  if(typeof raw==='string') { try { raw=JSON.parse(raw); } catch { throw effGeoError('INVALID_PATCH','JSON'); } }
  if(!effGeoRecord(raw))throw effGeoError('INVALID_PATCH','payload');
  effGeoValidateJson(raw,'payload');
  if(effGeoOwn(raw,'schema')) { if(raw.schema!==EFF_GEO_PATCH_SCHEMA)throw effGeoError('INVALID_PATCH','schema'); }
  else if(effGeoOwn(raw,'version')){ if(raw.version!==1||!effGeoRecord(raw.patches))throw effGeoError('INVALID_PATCH','version/patches'); raw={subRegionPatches:raw.patches}; }
  else raw={subRegionPatches:raw};
  if(effGeoOwn(raw,'priority')&&!Number.isFinite(raw.priority))throw effGeoError('INVALID_PATCH','priority');
  const legacy=raw.legacyGeoRedirects??{}, sanctuary=raw.sanctuaryPatches??{}, settlements=raw.settlementSafetyPatches??{};
  if(![legacy,sanctuary,settlements].every(effGeoRecord))throw effGeoError('INVALID_PATCH','redirect/settlement maps');
  for(const [k,v] of Object.entries(legacy))if(!effGeoId(k)||!Array.isArray(v)||!v.every(effGeoId))throw effGeoError('INVALID_PATCH',`legacyGeoRedirects.${k}`);
  for(const [k,v] of Object.entries(sanctuary))if(!k.trim()||!effGeoRecord(v)||!effGeoId(v.regionId)||!effGeoId(v.subRegionId))throw effGeoError('INVALID_PATCH',`sanctuaryPatches.${k}`);
  for(const [k,v] of Object.entries(settlements))if(!k.trim()||!effGeoRecord(v)||!effGeoId(v.subRegionId)||!Number.isFinite(v.safety))throw effGeoError('INVALID_PATCH',`settlementSafetyPatches.${k}`);
  const out={schema:EFF_GEO_PATCH_SCHEMA,patchId:typeof raw.patchId==='string'?raw.patchId.trim():'',title:typeof raw.title==='string'?raw.title.trim():'',priority:raw.priority??0,
    macroPatches:effGeoNormalizeRows(raw.macroPatches??{},'macroPatches'),subRegionPatches:effGeoNormalizeRows(raw.subRegionPatches??{},'subRegionPatches'),
    legacyGeoRedirects:Object.fromEntries(Object.entries(legacy).map(([k,v])=>[k,effGeoUnique(v)])),
    sanctuaryPatches:Object.fromEntries(Object.entries(sanctuary).map(([k,v])=>[k,{regionId:v.regionId,subRegionId:v.subRegionId}])),
    settlementSafetyPatches:Object.fromEntries(Object.entries(settlements).map(([k,v])=>[k,{subRegionId:v.subRegionId,safety:effGeoClamp(v.safety,0,100)}]))};
  const warnings=[];
  for(const [id,row] of Object.entries(raw.subRegionPatches??{}))if(row.polygon!=null&&!out.subRegionPatches[id].polygon)warnings.push({code:'INVALID_POLYGON',source:out.patchId,path:`subRegionPatches.${id}.polygon`});
  for(const warning of Array.isArray(raw.warnings)?raw.warnings:[])if(warning?.code==='INVALID_POLYGON'&&/^subRegionPatches\.[\w-]+\.polygon$/.test(warning.path)&&!warnings.some(w=>w.path===warning.path))warnings.push({code:warning.code,source:out.patchId,path:warning.path});
  if(warnings.length)out.warnings=warnings;
  return out;
}

let effGeoView, effGeoSignature, effGeoGeometry;
const effGeoBaseNames = Object.fromEntries(BASE_REGIONS.map(r=>[r.id,r]));
function effGeoAssemble(patches,local) {
  const sources=patches.map((s,i)=>({book:String(s.book??''),uid:Number.isFinite(s.uid)?s.uid:i,ordinal:Number.isFinite(s.ordinal)?s.ordinal:0,patch:normalizeGeoPatchPayload(s.patch??s)})).sort((a,b)=>a.patch.priority-b.patch.priority||effGeoCmp(a.book,b.book)||a.uid-b.uid||a.ordinal-b.ordinal);
  if(local?.enabled) sources.push({book:'@local',uid:0,ordinal:0,patch:normalizeGeoPatchPayload(local.patch)});
  const meaningful=sources.filter(({patch:p})=>[p.macroPatches,p.subRegionPatches,p.legacyGeoRedirects,p.sanctuaryPatches,p.settlementSafetyPatches].some(rows=>Object.keys(rows).length));
  const signature=effGeoCanonical(meaningful); if(effGeoView&&effGeoSignature===signature)return effGeoView;
  const macros={},subs={},legacy={...LEGACY_GEO_REDIRECTS},sanctuary={},settlements={},warnings=[];
  const macroTerms={...LEGACY_REGION_TERMS},subTerms={...LEGACY_SUBREGION_TERMS};
  const compatibility={...LEGACY_SUBREGION_REDIRECTS};
  for(const {subRegions,...r} of BASE_REGIONS){macros[r.id]={...r,subRegions:[]};macroTerms[r.id]=[r.name,r.shortName,...r.keywords];for(const sr of subRegions){subs[sr.id]={...sr};subTerms[sr.id]=[sr.name,...(sr.legacyNames||[])];}}
  for(const {patch,book} of meaningful){
    for(const warning of patch.warnings||[])warnings.push({...warning,source:warning.source||book});
    for(const id of Object.keys(patch.macroPatches).sort(effGeoCmp)) {
      if(!effGeoOwn(macros,id)){warnings.push({code:'UNKNOWN_MACRO',source:book,path:id});continue;}
      const row=patch.macroPatches[id]; if(row.name)macroTerms[id].push(macros[id].name);Object.assign(macros[id],row);
    }
    for(const id of Object.keys(patch.subRegionPatches).sort(effGeoCmp)) {
      const row=patch.subRegionPatches[id],old=subs[id]||{id,keywords:[],tags:[],notes:'',customTags:[],extraProps:{}};
      if(row.name&&old.name)(subTerms[id]??=[]).push(old.name);
      subs[id]={...old,...row,...(row.axisDelta?{axisDelta:{...old.axisDelta,...row.axisDelta}}:{})};
      if(row.deleted)compatibility[id]=row.redirectToSubRegion;
    }
    Object.assign(legacy,patch.legacyGeoRedirects);Object.assign(sanctuary,patch.sanctuaryPatches);Object.assign(settlements,patch.settlementSafetyPatches);
  }
  const active={},deleted=[],disabled=[];
  for(const id of Object.keys(subs)){
    const row=subs[id], reg=effGeoOwn(macros,row.regionId)?macros[row.regionId]:null;
    if(row.deleted||!reg||reg.disabled||!row.name){deleted.push(id);if(!row.deleted&&!reg)warnings.push({code:'UNKNOWN_PARENT',source:'effective',path:id});continue;}
    const exclude=new Set([...(row.excludedMarkers||[]),...(row.excludedTextKeywords||[])].map(effGeoName));
    {
      row.scopedTextKeywords=effGeoWords(row.scopedTextKeywords||[]);
      row.keywords=effGeoSplitWords([...(row.keywords||[]),...(row.extraTextKeywords||[]),...row.scopedTextKeywords,...(subTerms[id]||[]),...(row.origName?[row.origName]:[]),row.name]).filter(k=>!exclude.has(effGeoName(k)));
      row.customTags??=[]; row.extraProps??={}; row.safetyBaseOverride??=null;
    }
    if(!meaningful.length||effGeoOwn(effGeoBaseNames,reg.id)&&effGeoBaseNames[reg.id].subRegions.some(s=>s.id===id))reg.subRegions.push(row);
    active[id]=row;
  }
  for(const row of Object.values(active)) if(!macros[row.regionId].subRegions.includes(row))macros[row.regionId].subRegions.push(row);
  const regions=Object.values(macros).filter(r=>{if(r.disabled||!r.subRegions.length){disabled.push(r.id);return false;} return true;});
  if(!regions.length)throw effGeoError('INVALID_PATCH','all macro regions disabled');
  const regionById=Object.fromEntries(regions.map(r=>[r.id,r]));
  const leafRedirect={};
  function target(id){const seen=new Set();while(!effGeoOwn(active,id)&&!seen.has(id)){seen.add(id);const next=subs[id]?.redirectToSubRegion??compatibility[id];if(!next)return null;id=next;}return effGeoOwn(active,id)?id:null;}
  for(const id of effGeoUnique([...deleted,...Object.keys(compatibility)])){if(effGeoOwn(active,id))continue;const to=target(id);if(to)leafRedirect[id]=to;else if(subs[id]?.redirectToSubRegion)warnings.push({code:'INVALID_REDIRECT',source:'effective',path:id});}
  for(const id of disabled){if(!effGeoOwn(legacy,id))legacy[id]=macros[id].redirectToSubRegion?[macros[id].redirectToSubRegion]:effGeoBaseNames[id].subRegions.map(s=>s.id).filter(k=>effGeoOwn(active,k));}
  for(const [id,ids] of Object.entries(legacy)){legacy[id]=effGeoUnique(ids.map(target).filter(Boolean));if(!legacy[id].length&&ids.length)warnings.push({code:'INVALID_REDIRECT',source:'effective',path:id});}
  for(const [name,v] of Object.entries(sanctuary))if(active[v.subRegionId]?.regionId!==v.regionId){delete sanctuary[name];warnings.push({code:'INVALID_SANCTUARY',source:'effective',path:name});}
  for(const [name,v] of Object.entries(settlements))if(!effGeoOwn(active,v.subRegionId)){delete settlements[name];warnings.push({code:'INVALID_SETTLEMENT',source:'effective',path:name});}
  const dto={schema:'astaria.effective-geo.v1',geoRevision:effGeoView?effGeoView.geoRevision+1:0,geoHash:effGeoHash(signature),regions,regionById,subRegionById:active,deletedSubRegionIds:effGeoUnique([...deleted,...Object.keys(LEGACY_SUBREGION_TERMS).filter(id=>!active[id])]),disabledMacroIds:disabled,
    subRegionRedirects:leafRedirect,legacyGeoRedirects:legacy,sanctuaryPatches:sanctuary,settlementSafetyPatches:settlements,warnings};
  {
    const rows=JSON.parse(JSON.stringify(regions));
    REGIONS.splice(0,REGIONS.length,...rows);
    for(const key of Object.keys(REGION_BY_ID))delete REGION_BY_ID[key];
    for(const key of Object.keys(SUBREGION_BY_ID))delete SUBREGION_BY_ID[key];
    for(const r of rows){REGION_BY_ID[r.id]=r;for(const sr of r.subRegions)SUBREGION_BY_ID[sr.id]=sr;}
  }
  effGeoSignature=signature;effGeoGeometry=null;
  return effGeoView=effGeoFreeze({...dto,macroTerms,subTerms});
}
function getEffectiveGeo(){return effGeoView||effGeoAssemble([],null);}
function getGeoRevision(){return getEffectiveGeo().geoRevision;}
function effGeoHasOverlay(){getEffectiveGeo();return effGeoSignature!=='[]';}
function applyEffectiveGeoPatches(patches,local=null){getEffectiveGeo();return effGeoAssemble(patches,local);}

function effGeoDistance(a,b){return (a[0]-b[0])**2+(a[1]-b[1])**2;}
function effGeoShapes(){
  if(effGeoGeometry)return effGeoGeometry;
  const geo=getEffectiveGeo(), rows=[];
  for(const r of geo.regions)r.subRegions.forEach((sr,i)=>{
    const theta=-Math.PI/2+2*Math.PI*i/r.subRegions.length,p=sr.polygon&&effGeoPolygonInfo(sr.polygon);
    const seed=p?p.centroid:[effGeoClamp(r.nx+.032*Math.cos(theta),.02,.98),effGeoClamp(r.ny+.032*Math.sin(theta),.02,.98)];
    const polygon=p?sr.polygon:null;
    const bbox=polygon?polygon.reduce(([x0,y0,x1,y1],[x,y])=>[Math.min(x0,x),Math.min(y0,y),Math.max(x1,x),Math.max(y1,y)],[1,1,0,0]):null;
    rows.push({key:`${r.id}/${sr.id}`,regionId:r.id,subRegionId:sr.id,seed,polygon,bbox});
  });
  rows.sort((a,b)=>effGeoCmp(a.key,b.key));
  for(let pass=0;pass<8;pass++)for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
    const a=rows[i],b=rows[j];let x=b.seed[0]-a.seed[0],y=b.seed[1]-a.seed[1],d=Math.hypot(x,y);
    if(d>=.012)continue;if(d<1e-7){const t=(i*1.6180339+j*.754877)*2*Math.PI;x=Math.cos(t);y=Math.sin(t);d=0;}else{x/=d;y/=d;}
    const push=(.014-d)/2; if(!a.polygon)a.seed=[effGeoClamp(a.seed[0]-x*push,.015,.985),effGeoClamp(a.seed[1]-y*push,.015,.985)];if(!b.polygon)b.seed=[effGeoClamp(b.seed[0]+x*push,.015,.985),effGeoClamp(b.seed[1]+y*push,.015,.985)];
  }
  return effGeoGeometry={rows,byId:new Map(rows.map(r=>[r.subRegionId,r])),shapes:new Map()};
}
function effGeoInside(q,p){
  let inside=false;
  for(let i=0,j=p.length-1;i<p.length;j=i++){
    const a=p[j],b=p[i],u=b[0]-a[0],v=b[1]-a[1],d=u*u+v*v;
    const t=d?effGeoClamp(((q[0]-a[0])*u+(q[1]-a[1])*v)/d,0,1):0;
    if(effGeoDistance(q,[a[0]+t*u,a[1]+t*v])<=1.5e-4**2)return true;
    if((a[1]>q[1])!==(b[1]>q[1])&&q[0]<a[0]+u*(q[1]-a[1])/v)inside=!inside;
  }
  return inside;
}
function locateNormalizedPoint(nx,ny){
  if(![nx,ny].every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw effGeoError('INVALID_POINT','nx/ny');
  const q=[nx,ny],{rows}=effGeoShapes();let hit=null,nearest=null,hd=Infinity,nd=Infinity;
  const eps=1.5e-4;
  for(const r of rows){
    const d=effGeoDistance(q,r.seed);if(d<nd){nearest=r;nd=d;}
    if(r.bbox&&d<hd&&nx>=r.bbox[0]-eps&&ny>=r.bbox[1]-eps&&nx<=r.bbox[2]+eps&&ny<=r.bbox[3]+eps&&effGeoInside(q,r.polygon)){hit=r;hd=d;}
  }
  const r=hit||nearest;
  if(r)return {regionId:r.regionId,subRegionId:r.subRegionId,source:hit?'polygon':'voronoi'};
  const reg=getEffectiveGeo().regions.slice().sort((a,b)=>effGeoDistance(q,[a.nx,a.ny])-effGeoDistance(q,[b.nx,b.ny])||effGeoCmp(a.id,b.id))[0];
  return {regionId:reg.id,subRegionId:reg.subRegions[0].id,source:'anchor'};
}
function getSubRegionShape(id){
  const {byId,rows,shapes}=effGeoShapes(),r=byId.get(id);if(!r)return null;if(shapes.has(id))return shapes.get(id);
  let polygon=r.polygon||[[0,0],[1,0],[1,1],[0,1]];
  if(!r.polygon)for(const peer of rows){if(peer===r)continue;const d=p=>effGeoDistance(p,r.seed)-effGeoDistance(p,peer.seed),next=[];
    for(let i=0;i<polygon.length;i++){const a=polygon[i],b=polygon[(i+1)%polygon.length],u=d(a),v=d(b);if(u<=0)next.push(a);if((u<=0)!==(v<=0)){const t=u/(u-v);next.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}}
    polygon=next;if(!polygon.length)break;
  }
  const shape=effGeoFreeze({regionId:r.regionId,subRegionId:id,polygon,centroid:effGeoPolygonInfo(polygon)?.centroid||r.seed,source:r.polygon?'polygon':'voronoi'});shapes.set(id,shape);return shape;
}

function effGeoRegionForSite(reg,sr){
  const climate=EFF_GEO_CLIMATES[sr?.climateTypeOverride];
  if(!reg||!climate&&sr?.fiveDayRainRule==null&&!sr?.seasonalOverride)return reg;
  return {...reg,...(climate?{climateType:climate}:{}),...(sr?.seasonalOverride?{seasonal:sr.seasonalOverride}:{}),fiveDayRainRule:sr?.fiveDayRainRule??reg.fiveDayRainRule??false};
}
function effGeoResolveScope({regionIds=[],subRegionIds=[],excludedRegionIds=[],excludedSubRegionIds=[],unrestricted=false,wholeRegionIds=[]}={},geo=getEffectiveGeo()){
  const leaf=id=>effGeoOwn(geo.subRegionById,id)?id:geo.subRegionRedirects[id];
  const subs=new Set(subRegionIds.map(leaf).filter(Boolean));
  const leafParents=new Set(subRegionIds.filter(id=>effGeoOwn(geo.subRegionById,id)).map(id=>geo.subRegionById[id].regionId));
  const whole=new Set(),excluded=new Set(excludedSubRegionIds.map(leaf).filter(Boolean)),excludedWhole=new Set(),unresolved=[];
  for(const id of regionIds){if(effGeoOwn(geo.legacyGeoRedirects,id)){for(const to of geo.legacyGeoRedirects[id])subs.add(to);}else if(effGeoOwn(geo.regionById,id)){if(!leafParents.has(id)||wholeRegionIds.includes(id))whole.add(id);}else unresolved.push(id);}
  for(const id of excludedRegionIds){if(effGeoOwn(geo.legacyGeoRedirects,id)){for(const to of geo.legacyGeoRedirects[id])excluded.add(to);}else if(effGeoOwn(geo.regionById,id))excludedWhole.add(id);}
  for(const id of subRegionIds)if(!leaf(id))unresolved.push(id);
  return {wholeRegionIds:[...whole],subRegionIds:[...subs],excludedRegionIds:[...excludedWhole],excludedSubRegionIds:[...excluded],restricted:!unrestricted&&Boolean(regionIds.length||subRegionIds.length),unresolved};
}
function effGeoMatchesScope(scope,rid,sid){return !scope||(!scope.excludedRegionIds.includes(rid)&&!scope.excludedSubRegionIds.includes(sid)&&(!scope.restricted||scope.wholeRegionIds.includes(rid)||scope.subRegionIds.includes(sid)));}
function effGeoDisasterScope(ids){
  const geo=getEffectiveGeo(), subRegionIds=ids.filter(id=>geo.subRegionById[id]||geo.subRegionRedirects[id]);
  const regionIds=ids.filter(id=>!subRegionIds.includes(id));
  return effGeoResolveScope({regionIds,wholeRegionIds:regionIds,subRegionIds},geo);
}
function effGeoScopeParents(scope,geo=getEffectiveGeo()){return effGeoUnique([...scope.wholeRegionIds,...scope.subRegionIds.map(id=>geo.subRegionById[id]?.regionId).filter(Boolean)]);}
function effGeoLegacyTerms(){
  const g=getEffectiveGeo();
  return Object.entries(g.legacyGeoRedirects).map(([id,subs])=>({id,subs,terms:[id,...(g.macroTerms[id]||[])]}));
}
function effGeoLegacyIds(text){const normalized=effGeoName(text);return effGeoLegacyTerms().filter(r=>r.terms.some(t=>t&&normalized.includes(effGeoName(t)))).map(r=>r.id);}
function effGeoLegacySubIds(text) {
  const g=getEffectiveGeo(),normalized=effGeoName(text);
  return g.deletedSubRegionIds.filter(id=>normalized.includes(effGeoName(id))||(g.subTerms[id]||[]).some(t=>t&&normalized.includes(effGeoName(t))));
}
function effGeoLandmarkSite(item){return Object.fromEntries(['id','name','kind','nx','ny','safetyMode','safetyValue','sanctuary','pinToPrompt','notes'].map(k=>[k,item[k]]));}
function effGeoLandmarkBinding(item,geo=getEffectiveGeo()){
  if(item.geoMode!=='manual'){const p=locateNormalizedPoint(item.nx,item.ny);return {...item,regionId:p.regionId,subRegionId:p.subRegionId,bindingStatus:'valid'};}
  const id=effGeoOwn(geo.subRegionById,item.subRegionId)?item.subRegionId:geo.subRegionRedirects[item.subRegionId],sr=id&&geo.subRegionById[id];
  return sr?{...item,regionId:sr.regionId,subRegionId:id,bindingStatus:id===item.subRegionId?'valid':'redirected'}:{...item,bindingStatus:'unresolved'};
}
function effGeoSanctuaryMatch(loc){
  const g=getEffectiveGeo();
  for(const [name,p] of Object.entries(g.sanctuaryPatches)){
    const base=SANCTUARIES.find(x=>x.name===name);
    if(base?.pattern.test(loc)||loc.includes(name))return {...base,...p,name,desc:base?.desc||''};
  }
  return null;
}
function effGeoIsMacroEcho(nt, broadArr, shortParts) {
  if (broadArr.includes(nt) || shortParts.includes(nt)) return true;
  return broadArr.some(b => b.length >= 2 && nt.startsWith(b) && GEO_MACRO_POLITY_SUFFIX.test(nt.slice(b.length)));
}
function effGeoLocMatch(text,opts,legacyRegion){
  const g=getEffectiveGeo();
  const patchedSanctuary=effGeoSanctuaryMatch(text);
  const items=opts.customLandmarks??effGeoLandmarkProvider?.()??[];
  const whole=effGeoName(text);
  const segSpans=Array.from(
    whole.matchAll(/[^·\-－—>＞/／,，、;；\s]+/g),
    m=>({text:m[0],start:m.index,end:m.index+m[0].length})
  );
  const segments=segSpans.map(s=>s.text);
  const vesselSet=new Set(GEO_VESSEL_TERMS.map(effGeoName));
  const rawMatches=[];

  function hasGeoSuffix(seg,term){
    return seg===term||(seg.startsWith(term)&&GEO_COMPOUND_PLACE_SUFFIX.test(seg.slice(term.length)));
  }

  function enterAll(terms,regionId,subRegionId,kind,tier,landmark){
    for(const word of terms){
      const t=effGeoName(word);
      if(!t)continue;
      const effectiveTier=kind<4&&vesselSet.has(t)?'vessel':tier;
      let matchedSeg=false;
      for(let i=0;i<segments.length;i++){
        if(segments[i]===t||(t.length>1&&segments[i].includes(t))){
          const exact=segments[i]===t;
          rawMatches.push({
            t,pos:i,startPos:i,exact,
            geoAffix:exact||hasGeoSuffix(segments[i],t),
            regionId,subRegionId,kind,tier:effectiveTier,landmark
          });
          matchedSeg=true;
        }
      }
      if(!matchedSeg&&t.length>1&&whole.includes(t)){
        let from=0;
        while(from<=whole.length-t.length){
          const idx=whole.indexOf(t,from);
          if(idx<0)break;
          const endIdx=idx+t.length;
          let startPos=-1,endPos=-1;
          for(let i=0;i<segSpans.length;i++){
            if(segSpans[i].end>idx&&segSpans[i].start<endIdx){
              if(startPos<0)startPos=i;
              endPos=i;
            }
          }
          if(endPos>=0){
            const exact=idx===segSpans[startPos].start&&endIdx===segSpans[endPos].end;
            const tailRest=idx===segSpans[startPos].start?whole.slice(endIdx,segSpans[endPos].end):'';
            rawMatches.push({
              t,pos:endPos,startPos,exact,
              geoAffix:exact||(Boolean(tailRest)&&GEO_COMPOUND_PLACE_SUFFIX.test(tailRest)),
              regionId,subRegionId,kind,tier:effectiveTier,landmark
            });
          }
          from=idx+1;
        }
      }
    }
  }

  for(const l of items) if(l.bindingStatus!=='unresolved'&&effGeoOwn(g.subRegionById,l.subRegionId)){enterAll([l.name],l.regionId,l.subRegionId,5,'landmark',l);enterAll(l.aliases||[],l.regionId,l.subRegionId,4,'landmark',l);}
  if(opts.nx!=null||opts.ny!=null){const p=locateNormalizedPoint(opts.nx,opts.ny),lm=effGeoUnique(rawMatches.filter(m=>m.subRegionId===p.subRegionId).map(m=>m.landmark));return {region:REGION_BY_ID[p.regionId],subRegion:SUBREGION_BY_ID[p.subRegionId],explicit:true,landmark:lm.length===1&&lm[0]?effGeoLandmarkSite(lm[0]):undefined};}

  for(const r of g.regions){
    const scopedMacro=new Set([
      ...(r.scopedMacroKeywords||[]),
      ...r.subRegions.flatMap(sr=>sr.scopedTextKeywords||[])
    ].map(effGeoName));
    const macroAll=effGeoUnique([r.id,r.name,r.shortName,...r.keywords,...(g.macroTerms[r.id]||[])]);
    enterAll(macroAll.filter(k=>!scopedMacro.has(effGeoName(k))),r.id,null,2,'macro');
    enterAll(macroAll.filter(k=>scopedMacro.has(effGeoName(k))),r.id,null,2,'scoped');

    const broadArr=effGeoUnique([r.id,r.name,r.shortName,...r.adminRegions].map(effGeoName));
    const broad=new Set(broadArr);
    const shortParts=effGeoUnique(String(r.shortName||'').split(/[·\s]+/).filter(Boolean).map(effGeoName));

    for(const sr of r.subRegions){
      const scopedSub=new Set((sr.scopedTextKeywords||[]).map(effGeoName));
      const extraSet=new Set((sr.extraTextKeywords||[]).map(effGeoName));
      const srAllowed=effGeoUnique([
        sr.id,sr.name,
        ...sr.keywords.filter(k=>{
          const nk=effGeoName(k);
          return !broad.has(nk)||extraSet.has(nk)||scopedSub.has(nk);
        })
      ]);
      const strongTerms=[],macroDefaultTerms=[],scopedTerms=[];
      for(const k of srAllowed){
        const nk=effGeoName(k);
        if(scopedSub.has(nk))scopedTerms.push(k);
        else if(effGeoIsMacroEcho(nk,broadArr,shortParts))macroDefaultTerms.push(k);
        else strongTerms.push(k);
      }
      enterAll(strongTerms,r.id,sr.id,3,'strong');
      enterAll(macroDefaultTerms,r.id,sr.id,3,'macro_default');
      enterAll(scopedTerms,r.id,sr.id,3,'scoped');
    }
  }
  for(const {terms,subs} of effGeoLegacyTerms()){const sr=g.subRegionById[subs[0]];if(sr)enterAll(terms,sr.regionId,sr.id,3,'strong');}
  for(const [old,id] of Object.entries(g.subRegionRedirects)){const sr=g.subRegionById[id];enterAll([old,...(g.subTerms[old]||[])],sr.regionId,id,3,'strong');}
  if(patchedSanctuary){return {region:REGION_BY_ID[patchedSanctuary.regionId],subRegion:SUBREGION_BY_ID[patchedSanctuary.subRegionId],explicit:true};}

  // Step A: demote transport vessel terms whenever any real place matched
  const nonVessel=rawMatches.filter(m=>m.tier!=='vessel');
  let pool=nonVessel.length?nonVessel:rawMatches;

  // Step B: strip shorter parasitic subRegion matches contained within an exact macro-region span
  const exactMacroSpans=pool.filter(m=>m.tier==='macro'&&m.exact);
  if(exactMacroSpans.length>0){
    pool=pool.filter(m=>{
      if(!m.subRegionId)return true;
      const mStart=m.startPos??m.pos;
      return !exactMacroSpans.some(a=>{
        const aStart=a.startPos??a.pos;
        return a.regionId===m.regionId&&mStart>=aStart&&m.pos<=a.pos&&(m.t.length<a.t.length||mStart>aStart||m.pos<a.pos);
      });
    });
  }

  // Step C: scoped generic terms cannot hijack across core geographic anchors
  const coreAnchors=pool.filter(m=>m.tier!=='scoped'&&m.tier!=='vessel');
  if(coreAnchors.length>0){
    const anchoredRegions=new Set(coreAnchors.map(m=>m.regionId));
    const maxStrongPosByRegion=new Map();
    for(const m of coreAnchors){
      if((m.tier==='strong'||m.kind>=4)&&m.subRegionId){
        const cur=maxStrongPosByRegion.get(m.regionId)??-1;
        if(m.pos>cur)maxStrongPosByRegion.set(m.regionId,m.pos);
      }
    }
    const strongSubsByRegion=new Map();
    for(const m of coreAnchors){
      if((m.tier==='strong'||m.kind>=4)&&m.subRegionId&&m.pos===maxStrongPosByRegion.get(m.regionId)){
        if(!strongSubsByRegion.has(m.regionId))strongSubsByRegion.set(m.regionId,new Set());
        strongSubsByRegion.get(m.regionId).add(m.subRegionId);
      }
    }
    pool=pool.filter(m=>{
      if(m.tier!=='scoped')return true;
      if(!anchoredRegions.has(m.regionId))return false;
      const strongSubs=strongSubsByRegion.get(m.regionId);
      return !(strongSubs?.size&&m.subRegionId&&!strongSubs.has(m.subRegionId));
    });
  }

  // Preserve full pre-D1 evidence for multi-segment homonym disambiguation
  const ancestorEvidence=[...pool];

  // Step D1: within a macro region, concrete strong/landmark subRegions suppress null-subRegion and foreign macro_default echoes
  const strongSubByRegion=new Map();
  for(const m of pool){
    if((m.tier==='strong'||m.kind>=4)&&m.subRegionId){
      if(!strongSubByRegion.has(m.regionId))strongSubByRegion.set(m.regionId,[]);
      strongSubByRegion.get(m.regionId).push(m);
    }
  }
  pool=pool.filter(m=>{
    const strongs=strongSubByRegion.get(m.regionId);
    if(!strongs?.length)return true;
    if(!m.subRegionId)return false;
    if(m.tier==='macro_default'&&!strongs.some(s=>s.subRegionId===m.subRegionId))return false;
    return true;
  });

  // Step D2: once an earlier segment locked an exact core anchor (or exact strong/landmark subRegion),
  // reject trailing foreign-region (or foreign-subRegion) non-exact/non-geoAffix shop substrings
  const exactCoreAnchors=pool.filter(m=>m.tier!=='scoped'&&m.tier!=='vessel'&&m.exact);
  if(exactCoreAnchors.length>0){
    pool=pool.filter(m=>{
      if(m.exact||m.geoAffix)return true;
      const mStart=m.startPos??m.pos;
      return !exactCoreAnchors.some(a=>a.pos<mStart&&(
        a.regionId!==m.regionId||
        ((a.tier==='strong'||a.kind>=4)&&Boolean(a.subRegionId)&&a.subRegionId!==m.subRegionId)
      ));
    });
  }

  const dedup=new Map();
  for(const m of pool){
    const key=`${m.kind}|${m.regionId}|${m.subRegionId}|${m.landmark?.id||''}|${m.t}`;
    const prev=dedup.get(key);
    if(!prev||m.pos>prev.pos||(m.pos===prev.pos&&Number(m.exact)>Number(prev.exact)))dedup.set(key,m);
  }
  const matches=[...dedup.values()];
  const parentRegionId=coreAnchors.find(m=>m.tier==='macro'||m.tier==='macro_default')?.regionId||legacyRegion?.id;
  for(const m of matches)m.parent=parentRegionId===m.regionId;

  matches.sort((a,b)=>b.pos-a.pos||b.t.length-a.t.length||Number(b.exact)-Number(a.exact)||Number(b.parent)-Number(a.parent)||b.kind-a.kind||(a.landmark&&b.landmark?Number(a.landmark.id.slice(3))-Number(b.landmark.id.slice(3)):0)||effGeoCmp(`${a.regionId}/${a.subRegionId}`,`${b.regionId}/${b.subRegionId}`));
  let m=matches[0];
  if(!m)return null;

  // Step E: generalized homonym disambiguation anchored on rightmost valid matched segment m.pos
  if(m.kind===3){
    const pivotMatches=matches.filter(row=>row.kind===3&&row.pos===m.pos&&row.t===m.t&&row.exact===m.exact);
    const candidates=[...new Map(pivotMatches.map(row=>[row.subRegionId,row])).values()];
    if(candidates.length>1){
      const mStart=m.startPos??m.pos;
      const ancestors=ancestorEvidence.filter(a=>a.pos<mStart);
      let resolved=candidates.filter(c=>ancestors.some(a=>a.subRegionId===c.subRegionId&&a.t!==m.t&&a.tier==='strong'));
      if(resolved.length!==1){
        const candRegions=new Set(candidates.map(c=>c.regionId));
        const prior=ancestors.filter(a=>candRegions.has(a.regionId)).sort((a,b)=>b.pos-a.pos||b.t.length-a.t.length);
        if(prior.length>0){
          const topPos=prior[0].pos;
          const topRegions=new Set(prior.filter(a=>a.pos===topPos).map(a=>a.regionId));
          if(topRegions.size===1){
            const targetRegion=[...topRegions][0];
            resolved=candidates.filter(c=>c.regionId===targetRegion);
          }
        }
      }
      if(resolved.length===1)m=resolved[0];
      else return {region:REGION_BY_ID[m.regionId],subRegion:null,explicit:false,ambiguousLocation:true};
    }
  }
  return {region:REGION_BY_ID[m.regionId],subRegion:m.subRegionId?SUBREGION_BY_ID[m.subRegionId]:null,explicit:Boolean(m.subRegionId),landmark:m.landmark?effGeoLandmarkSite(m.landmark):undefined};
}
let effGeoLandmarkProvider;
function setGeoLandmarkProvider(provider){effGeoLandmarkProvider=provider;}
installGeoRuntimeHooks({locate:effGeoLocMatch,disasterRegions:ids=>effGeoScopeParents(effGeoDisasterScope(ids)),
  sanctuary:(loc,r,sr,old)=>{
    const next=effGeoSanctuaryMatch(loc);
    if(next)return next.regionId===r.id&&next.subRegionId===sr?.id?next:null;
    if(old&&effGeoOwn(getEffectiveGeo().sanctuaryPatches,old.name))return null;
    return old&&(!old.regionId||old.regionId===r.id)&&(!old.subRegionId||old.subRegionId===sr?.id)?old:null;
  }});

function effGeoCleanLandmark(draft){
  const reject=k=>{throw effGeoError('BAD_LANDMARK',k);};
  if(!effGeoRecord(draft))reject('object');
  function txt(v,key,max,required=false){if(typeof v!=='string')reject(key);const out=v.replace(/[\x00-\x1f\x7f\u2028\u2029]/g,' ').trim();if(/[<>]|\{\{|\}\}/.test(out)||[...out].length>max||(required&&!out))reject(key);return out;}
  const name=txt(draft.name,'name',24,true),rawAliases=draft.aliases??[];
  if(!Array.isArray(rawAliases)||rawAliases.length>4)reject('aliases');
  const aliases=[...new Map(rawAliases.map(a=>{const v=txt(a,'aliases',24,true);return [effGeoName(v),v];})).values()].filter(a=>effGeoName(a)!==effGeoName(name));
  const kind=draft.kind??'marker';if(!effGeoOwn(EFF_GEO_KINDS,kind))reject('kind');
  const [,defaultIcon,defaultMode,defaultValue]=EFF_GEO_KINDS[kind],safetyMode=draft.safetyMode??defaultMode;
  if(!['inherit','delta','override'].includes(safetyMode))reject('safetyMode');
  let safetyValue=draft.safetyValue??(safetyMode===defaultMode?defaultValue:safetyMode==='override'?50:0);
  if(!Number.isFinite(safetyValue)||safetyMode==='delta'&&(safetyValue< -30||safetyValue>35)||safetyMode==='override'&&(safetyValue<5||safetyValue>96))reject('safetyValue');
  if(safetyMode==='inherit')safetyValue=0;
  const {nx,ny}=draft;if(![nx,ny].every(v=>Number.isFinite(v)&&v>=0&&v<=1))reject('nx/ny');
  const geoMode=draft.geoMode??'auto';if(!['manual','auto'].includes(geoMode))reject('geoMode');
  for(const k of ['sanctuary','pinToPrompt','pinnedPermanent'])if(effGeoOwn(draft,k)&&typeof draft[k]!=='boolean')reject(k);
  if(draft.customTags!=null&&(!Array.isArray(draft.customTags)||!draft.customTags.every(x=>typeof x==='string')))reject('customTags');
  return {name,aliases,nx:Math.round(nx*1e4)/1e4,ny:Math.round(ny*1e4)/1e4,regionId:draft.regionId,subRegionId:draft.subRegionId,geoMode,kind,
    icon:Object.values(EFF_GEO_KINDS).some(d=>d[1]===draft.icon)?draft.icon:defaultIcon,safetyMode,safetyValue,sanctuary:kind==='sanctuary'||draft.sanctuary===true,pinToPrompt:draft.pinToPrompt!==false,
    notes:txt(draft.notes??'','notes',45),pinnedPermanent:draft.pinnedPermanent===true,customTags:effGeoWords(draft.customTags??[]),extraProps:effGeoExtraProps(draft.extraProps??{},'extraProps','BAD_LANDMARK')};
}
function effGeoLandmarkRecord(raw){
  const out={schema:'astaria.landmarks.v1',seq:Number.isSafeInteger(raw?.seq)&&raw.seq>=0?raw.seq:0,items:[]};
  const seen=new Set();
  for(const row of Array.isArray(raw?.items)?raw.items:[]){
    if(!/^lm_[1-9]\d*$/.test(row?.id)||!Number.isSafeInteger(Number(row.id.slice(3)))||!Number.isSafeInteger(row.createdAtMsgId)||row.createdAtMsgId<0||seen.has(row.id))continue;
    try{const item=effGeoCleanLandmark(row);out.seq=Math.max(out.seq,Number(row.id.slice(3)));seen.add(row.id);out.items.push({...item,id:row.id,createdAtMsgId:item.pinnedPermanent?0:row.createdAtMsgId});}catch{/* ignore invalid persisted row */}
  }
  return out;
}
function effGeoActiveLandmarks(raw,maxMsgId){return effGeoLandmarkRecord(raw).items.filter(l=>l.pinnedPermanent||l.createdAtMsgId<=maxMsgId).map(l=>effGeoLandmarkBinding(l));}
function getActiveCustomLandmarks(vault,maxMsgId){return effGeoActiveLandmarks(vault.host.getVariables({type:'chat'})?.[CUSTOM_LANDMARK_KEY],maxMsgId);}

module.exports={normalizeGeoPatchPayload,applyEffectiveGeoPatches,getEffectiveGeo,getGeoRevision,locateNormalizedPoint,getSubRegionShape,
  effGeoHasOverlay,effGeoRegionForSite,effGeoDisasterScope,effGeoResolveScope,effGeoMatchesScope,effGeoScopeParents,effGeoLegacyIds,effGeoLegacySubIds,effGeoLandmarkRecord,effGeoLandmarkBinding,effGeoActiveLandmarks,setGeoLandmarkProvider,
  getActiveCustomLandmarks,effGeoCleanLandmark,effGeoCanonical,effGeoError,effGeoName,EFF_GEO_KINDS,CUSTOM_LANDMARK_KEY};
