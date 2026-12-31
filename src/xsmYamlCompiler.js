const { LORE_IMAGE_BLOCK_RE } = require('./catalog/creatureEcologyCatalog');
const { entryReferenceToken } = require('./entryIdentity');
const { xsmYamlLexicon } = require('./catalog/xsmLexiconCatalog');
const { PHENO_SLOT_DOSSIER_CODES, PHENO_SEVERITY_CODES, PHENO_VALENCE_CODES, SKY_DOSSIER_WEATHER_CODES, SKY_JUST_CLEARED_LABEL, WEATHER_TIER_CODES } = require('./catalog/domainSignalCatalog');
const { FESTIVALS, parseCalendarAppearDateExpr, parseCalendarWeekdayExpr, parseCalendarClockWindow, parseCalendarAppearTimeLegacy } = require('./calendar');
const { biomeLexResolve } = require('./catalog/geoCatalog');
const { poolAdmParseGeo, poolAdmMonths, poolAdmPeriods, poolAdmParseSky, poolAdmResourceWeight } = require('./poolAdmission');

const xsmYamlProtocols={weather:'rules',creature:'creature-rules',phenology:'phenology-rules',plant:'plant-rules',material:'material-rules'};

const xsmYamlNewEntity=new Set(['体型档位','食性角色','社会习性','生态位阶','全局显现']);
const xsmYamlFlat={'适用大区':'适用大区','适用子区':'适用子区','适用月份':'适用月份','出现时段':'出现时段','触发时段':'出现时段','活动时段':'出现时段','出现日期':'出现日期','星期':'星期','时刻':'时刻','出现时间':'出现时间','安全度':'安全度','安全':'安全度','稀有权重':'基础权重','现象组':'现象组','前置天象':'前置天象','互斥天象':'互斥天象'};
const xsmYamlOwn=(o,k)=>Object.hasOwn(o||{},k);
const xsmYamlBadKey=k=>['__proto__','constructor','prototype','<<'].includes(k);
const xsmYamlHeader=/^([ \t]*)([^\s:：][^:：]*?)\s*[:：][ \t]*(.*)$/;
const xsmYamlDiagnostic=(code,line,fieldPath,message,suggestion,severity='error')=>({code,severity,line,fieldPath,message:`第 ${line} 行：${message}`,suggestion});
const xsmYamlWarn=(code,line,path,message,suggestion)=>xsmYamlDiagnostic(code,line,path,message,suggestion,'warning');
const xsmYamlOrdered=ds=>ds.slice().sort((a,b)=>a.line-b.line);

function splitEntrySections(rawContent,domain){
  const raw=String(rawContent??''),lines=[];let start=0;
  for(const text of raw.split(/(?<=\n)/)){lines.push({text:text.replace(/\r?\n$/,''),start,end:start+text.length});start+=text.length;}
  const comments=Array.from(raw.matchAll(/<%#[\s\S]*?%>/g));
  const lineAt=i=>1+(raw.slice(0,i).match(/\n/g)||[]).length;
  const legacyBlocks=comments.filter(m=>new RegExp(`^<%#\\s*astaria-${xsmYamlProtocols[domain]}:v1\\b`).test(m[0])).map(m=>({key:xsmYamlProtocols[domain],start:m.index,end:m.index+m[0].length,line:lineAt(m.index),endLine:lineAt(m.index+m[0].length-1),indent:0,text:m[0]}));
  // Image captions may be identical to rule names; mask them without moving source spans.
  const masked = raw.replace(LORE_IMAGE_BLOCK_RE, block => block.replace(/[^\r\n]/g, ' '));
  const safe=lines.map(row=>comments.some(m=>row.start<m.index+m[0].length&&row.end>m.index)?'':masked.slice(row.start,row.start+row.text.length));
  // Loose cards retain the metadata that pack expansion strips before compilation.
  const skyDomain=domain==='weather'||domain==='phenology';
  const first=safe.findIndex(s=>s.trim()&&!/^\s*#/.test(s)&&!(skyDomain&&/^\s*(?:编号|外号|俗称|别名|触发词|状态)\s*[:：]/.test(s)));
  const firstHeader=xsmYamlHeader.exec(safe[first]||'');
  const weatherDossier=domain==='weather'?xsmYamlLexicon.weatherDossier:null;
  const next=first+1+safe.slice(first+1).findIndex(s=>s.trim()&&!/^\s*#/.test(s));
  const wrapper=[first,next].find(i=>{
    const m=xsmYamlHeader.exec(safe[i]||'');
    if(!m||m[3].trim()||m[1].length!==(firstHeader?.[1].length??0))return false;
    if(weatherDossier)return weatherDossier.header.test(m[2]);
    return domain==='phenology'&&i===next&&/手记$/.test(firstHeader?.[2])&&!xsmYamlOwn(xsmYamlLexicon.sections,m[2])&&
      safe.slice(i+1).some(line=>/^\s+(?:环境条件|触发条件|出现门限|前置天象|互斥天象)\s*[:：]/.test(line));
  });
  let indent=firstHeader?.[1].length??0, wrapperEnd=wrapper;
  if(wrapper!==undefined){
    const outer=xsmYamlHeader.exec(safe[wrapper])[1].length;
    wrapperEnd=wrapper+1;
    while(wrapperEnd<lines.length&&(!safe[wrapperEnd].trim()||/^\s*#/.test(safe[wrapperEnd])||/^\s*/.exec(safe[wrapperEnd])[0].length>outer))wrapperEnd++;
    const children=safe.slice(wrapper+1,wrapperEnd).map(s=>xsmYamlHeader.exec(s)).filter(Boolean);
    if(children.length)indent=Math.min(...children.map(m=>m[1].length));
  }else if(firstHeader&&!firstHeader[3].trim()&&!/^(?:能力|材料价值|景象|旅人手记|核心定义|生态与习性|外形|栖息地|技能|掉落)$/.test(firstHeader[2])&&!xsmYamlOwn(xsmYamlLexicon.sections,firstHeader[2])&&!xsmYamlNewEntity.has(firstHeader[2])){
    const child=safe.slice(first+1).find(s=>s.trim()&&!/^\s*#/.test(s)),sub=xsmYamlHeader.exec(child||'');
    if(sub&&sub[1].length>indent)indent=sub[1].length;
  }
  // A category heading and display-only tier/icon are also emitted by the legacy editor.
  // Activate dossier YAML only when the wrapper actually contains a V2 rule field.
  const hasWeatherDossier=weatherDossier&&wrapper!==undefined&&safe.slice(wrapper+1,wrapperEnd).some(line=>{
    const m=xsmYamlHeader.exec(line);
    return m&&m[1].length===indent&&(weatherDossier.geo.includes(m[2])||['出现地貌','天色前提','三维约束'].includes(m[2]));
  });
  const sections=[],remove=[];let natural=false;
  for(let i=0;i<lines.length;i++){
    const m=xsmYamlHeader.exec(safe[i]);if(!m||m[1].length!==indent||m[2].startsWith('#'))continue;
    const key=m[2],section=xsmYamlOwn(xsmYamlLexicon.sections,key)?xsmYamlLexicon.sections[key]:undefined;
    const dossier=hasWeatherDossier&&i>wrapper&&i<wrapperEnd&&(weatherDossier.geo.includes(key)||xsmYamlOwn(weatherDossier.fields,key));
    const field=xsmYamlOwn(xsmYamlLexicon.fields[domain]?.[''],key)||xsmYamlOwn(xsmYamlFlat,key);
    if(!section&&!xsmYamlNewEntity.has(key)&&!field&&!dossier)continue;
    const ownNew=Boolean(section||xsmYamlNewEntity.has(key)||dossier||xsmYamlLexicon.fields[domain]?.环境条件?.[key]?.kind==='entryRefs');
    let end=i+1,last=i;
    while(end<lines.length){const s=safe[end];if(!s.trim()||/^\s*#/.test(s)){end++;continue;}if((/^\s*/.exec(s)[0].length)<=indent)break;last=end++;}
    const a=lines[i].start,b=lines[last].end;
    sections.push({key,start:a,end:b,line:i+1,endLine:last+1,indent,text:raw.slice(a,b),...(dossier?{dossier:true}:{})});
    if(ownNew){remove.push([a,b]);natural=true;}
    i=last;
  }
  let narrativeBody=raw;
  for(const [a,b] of remove.reverse())narrativeBody=narrativeBody.slice(0,a)+narrativeBody.slice(b);
  return {domain,hasNatural:natural,rawContent:raw,narrativeBody,sections:natural?sections:[],legacyBlocks};
}

// Scan flow syntax without splitting a quoted scalar, a URL, or nested collections.
function xsmYamlTokens(text,separator){
  const parts=[];let start=0,quote='',stack=[];
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quote){if(c==='\\'&&quote==='"'){i++;continue;}if(c===quote){if(quote==="'"&&text[i+1]==="'"){i++;continue;}quote='';}continue;}
    if((c==='"'||c==="'")&&(i===0||/[\s,:：{\[]/.test(text[i-1]))){quote=c;continue;}
    if(c==='['||c==='{')stack.push(c);else if(c===']'||c==='}'||c===')'&&stack.at(-1)==='[')stack.pop();
    if(!stack.length&&separator.includes(c)){parts.push(text.slice(start,i));start=i+1;}
  }
  parts.push(text.slice(start));return parts;
}
function xsmYamlUnquote(text){
  if(text.startsWith('"'))return JSON.parse(text);
  if(text.startsWith("'")){if(!/^'(?:[^']|'')*'$/.test(text))throw Error('quote');return text.slice(1,-1).replace(/''/g,"'");}
  return text;
}
function xsmYamlComment(text){
  let q='';for(let i=0;i<text.length;i++){const c=text[i];if(q){if(q==='"'&&c==='\\')i++;else if(c===q){if(q==="'"&&text[i+1]==="'")i++;else q='';}}else if(c==='"'||c==="'")q=c;else if(c==='#'&&(i===0||/\s/.test(text[i-1])))return text.slice(0,i).trimEnd();}return text.trimEnd();
}
function parseSafeNaturalYaml(split){
  const ast=[],diagnostics=[];let count=0,total=0;
  for(const span of split.sections){
    const sectionPath=span.key;
    const fail=(code,line,path,message,suggestion)=>{throw Object.assign(new Error(message),{diag:xsmYamlDiagnostic(code,line,path,message,suggestion)});};
    const syntax=(line,path)=>fail('INVALID_YAML_SYNTAX',line,path,`「${path}」的缩进或集合格式不合法。`,'使用同级等量空格、中文键与冒号；列表使用「- 」或方括号。');
    const budget=(line,path,depth)=>{if(depth>24||++count>4096)fail('YAML_LIMIT_EXCEEDED',line,path,'规则超过深度或节点上限。','将规则拆成较短的独立节。');};
    const unsafe=(line,path)=>fail('UNSAFE_YAML',line,path,'规则包含禁止的键或 YAML 特性。','去掉 tab 缩进、锚点、别名、标签、合并键和原型属性。');
    const decode=(s,line,path)=>{try{return xsmYamlUnquote(s);}catch{syntax(line,path);}};
    const keyVal=(s,line,path)=>{const m=/^((?:"(?:\\.|[^"\\])*"|'(?:[^']|'')*'|[^:：]+?))\s*[:：]\s*(.*)$/.exec(s);if(!m)syntax(line,path);const key=decode(m[1].trim(),line,path);if(xsmYamlBadKey(key))unsafe(line,`${path}.${key}`);return [key,m[2]];};
    const flow=(s,line,path,depth)=>{
      budget(line,path,depth);s=s.trim();
      if(/^(?:[&*!]|<<|(?:NaN|[+-]?Infinity|[+-]?\.inf|\.nan)$)/i.test(s))unsafe(line,path);
      if(/^\[\s*[+-]?\d+(?:\.\d+)?\s*[,，]\s*[+-]?\d+(?:\.\d+)?\s*\)$/.test(s))return {kind:'scalar',text:s,line};
      if(s.startsWith('[')||s.startsWith('{')){
        const list=s[0]==='[', end=list?']':'}';if(!s.endsWith(end))syntax(line,path);
        const tokens=s.slice(1,-1).trim()?xsmYamlTokens(s.slice(1,-1),',，、'):[];
        if(list)return {kind:'list',line,items:tokens.map((t,i)=>flow(t,line,`${path}[${i}]`,depth+1))};
        return {kind:'map',line,entries:tokens.map(t=>{const [key,value]=keyVal(t.trim(),line,path);return {key,line,value:flow(value,line,`${path}.${key}`,depth+1)};})};
      }
      if(/^(?:>|\|)(?:[+\-\d]*)$/.test(s)||s.includes('<%'))unsafe(line,path);
      return {kind:'scalar',text:decode(s,line,path),line};
    };
    try{
      total+=span.text.length+(span.w3Literal?.length||0);
      if(total>65536)fail('YAML_LIMIT_EXCEEDED',span.line,sectionPath,'单条卡片规则文本超过 65536 字符。','缩短结构化规则区。');
      const rows=span.text.split(/\r?\n/).flatMap((s,i)=>{
        const line=span.w3LineMap?.[i-1]??(span.line+i),pad=/^[ \t]*/.exec(s)[0];if(pad.includes('\t'))unsafe(line,sectionPath);
        const text=xsmYamlComment(s.slice(pad.length));return text.trim()?[{line,indent:pad.length,text}]:[];
      });
      let at=0;
      function valueOf(value,row,path,depth){
        if(value.trim())return flow(value,row.line,path,depth);
        return rows[at]?.indent>row.indent?block(rows[at].indent,path,depth):flow('',row.line,path,depth);
      }
      function block(indent,path,depth){
        const line=rows[at].line;budget(line,path,depth);
        if(/^-(?:\s|$)/.test(rows[at].text)){
          const items=[];
          while(rows[at]?.indent===indent&&/^-(?:\s|$)/.test(rows[at].text)){
            const row=rows[at++],v=row.text.replace(/^-\s*/,''),p=`${path}[${items.length}]`;
            // A weather ID is one scalar, not a one-key YAML mapping.
            const skyRef=/^(?:weather[:：]|["']|[^:：]+[#＃])/.test(v)&&/(?:^|\.)(?:前置天象|互斥天象)$/.test(path);
            if(!skyRef&&xsmYamlHeader.test(v)&&!v.startsWith('{')&&!/^https?:/.test(v)){
              const [key,text]=keyVal(v,row.line,p),col=row.indent+row.text.length-v.length;
              const entries=[{key,line:row.line,value:valueOf(text,{...row,indent:col},`${p}.${key}`,depth+1)}];
              if(rows[at]?.indent>indent){const more=block(rows[at].indent,p,depth+1);if(more.kind!=='map')syntax(more.line,p);entries.push(...more.entries);}
              items.push({kind:'map',line:row.line,entries});
            }else items.push(valueOf(v,row,p,depth+1));
          }
          return {kind:'list',line,items};
        }
        const entries=[];while(rows[at]?.indent===indent&&!/^-(?:\s|$)/.test(rows[at].text)){
          const row=rows[at++],[key,text]=keyVal(row.text,row.line,path);
          entries.push({key,line:row.line,value:valueOf(text,row,`${path}.${key}`,depth+1)});
        }
        return {kind:'map',line,entries};
      }
      if(!rows.length)continue;
      const row=rows[at++],[key,text]=keyVal(row.text,row.line,sectionPath);
      // W3 flat fields are dossier literals, not YAML (e.g. sky expressions and impact prose).
      // W3 structured fields instead use the same bounded map/flow parser as natural YAML.
      let value;
      if(span.w3Literal!==undefined){
        budget(row.line,sectionPath,0);
        value={kind:'scalar',line:row.line,text:span.w3Literal};
        at=rows.length;
      }else value=valueOf(text,row,sectionPath,0);
      if(at!==rows.length)syntax(rows[at].line,sectionPath);
      ast.push({kind:'map',entries:[{key,line:row.line,value,...(span.dossier?{dossier:true}:{})}],line:row.line});
    }catch(e){diagnostics.push(e.diag||xsmYamlDiagnostic('INVALID_YAML_SYNTAX',span.line,sectionPath,'无法解析规则节。','核对冒号、引号和缩进。'));}
  }
  return {ast,diagnostics:xsmYamlOrdered(diagnostics)};
}

const xsmYamlNumber='[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
const xsmYamlScalar=n=>n?.kind==='scalar'?n.text:undefined;
const xsmYamlClockScalarRe=/^\d{1,2}[:：]\d{2}$/;
function xsmYamlScheduleText(node,kind){
  if(node?.kind==='scalar')return String(node.text||'').trim();
  if(node?.kind==='list'){
    const items=node.items||[];
    if(!items.length)return '';
    if(kind==='scheduleClock'||kind==='scheduleLegacy'){
      if(items.length===2&&items.every(x=>x?.kind==='scalar'&&xsmYamlClockScalarRe.test(String(x.text||'').trim()))){
        return `[${items[0].text.trim()}, ${items[1].text.trim()}]`;
      }
      const chunks=[];
      for(const it of items){
        if(it?.kind==='scalar'){
          const t=String(it.text||'').trim();
          if(t)chunks.push(t);
        }else if(it?.kind==='list'&&it.items?.length===2&&it.items.every(x=>x?.kind==='scalar'&&xsmYamlClockScalarRe.test(String(x.text||'').trim()))){
          chunks.push(`[${it.items[0].text.trim()}, ${it.items[1].text.trim()}]`);
        }else{
          return undefined;
        }
      }
      return chunks.join('、');
    }
    if(items.every(x=>x?.kind==='scalar'))return items.map(x=>String(x.text||'').trim()).filter(Boolean).join('、');
  }
  return undefined;
}
function xsmYamlValidateSchedule(kind,raw){
  if(kind==='scheduleDate')return parseCalendarAppearDateExpr(raw);
  if(kind==='scheduleWeekday')return parseCalendarWeekdayExpr(raw);
  if(kind==='scheduleClock')return parseCalendarClockWindow(raw);
  return parseCalendarAppearTimeLegacy(raw);
}
const xsmYamlEqual=(a,b)=>a===b||a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>xsmYamlOwn(b,k)&&xsmYamlEqual(a[k],b[k]));
const xsmYamlGet=(o,path)=>path.reduce((v,k)=>xsmYamlOwn(v,k)?v[k]:undefined,o);
function xsmYamlSet(o,path,value){for(const k of path.slice(0,-1))o=o[k]??={};o[path.at(-1)]=value;}
function xsmYamlMerge(...layers){
  const clone=v=>Array.isArray(v)?v.map(clone):v&&typeof v==='object'?xsmYamlMerge(v):v;
  const out={};for(const layer of layers)for(const [k,v] of Object.entries(layer||{}))if(!xsmYamlBadKey(k))out[k]=v&&typeof v==='object'&&!Array.isArray(v)?xsmYamlMerge(out[k],v):clone(v);
  return out;
}
function xsmYamlSpatial(value,kind,geo){
  if(!geo)return [];
  const sub=kind==='subregion',table=sub?geo.subRegionById:geo.regionById;
  if(xsmYamlOwn(table,value))return [value];
  const redirects=sub?geo.subRegionRedirects:geo.legacyGeoRedirects,terms=sub?geo.subTerms:geo.macroTerms;
  if(xsmYamlOwn(redirects,value))return [value];
  const rows=Object.values(table||{}).filter(r=>[r.name,r.shortName,...(r.keywords||[]),...(terms?.[r.id]||[])].includes(value)).map(r=>r.id);
  for(const id of Object.keys(redirects||{}))if(terms?.[id]?.includes(value))rows.push(id);
  return [...new Set(rows)];
}

function normalizeToXsmIR(parsed,domain,effectiveGeo){
  const diagnostics=[...parsed.diagnostics],items=[], fields=xsmYamlLexicon.fields[domain]||{};
  const spaces={'':'entity',环境条件:'gate',生态偏好:'preference',抽选调度:'pool',环境修正:'instant',伴生修正:'instant',跨槽余波:'aftermath'};
  const report=(code,n,p,m,s,w=false)=>diagnostics.push((w?xsmYamlWarn:xsmYamlDiagnostic)(code,n.line,p,m,s));
  const unknown=(n,p,keys)=>report('UNKNOWN_RULE_FIELD',n,p,`未知规则字段「${p}」。`,`可写：${keys.length?keys.slice(0,10).join('、'):'请改用本域支持的规则节'}。`);
  const reserved=(n,p)=>report('UNIMPLEMENTED_ENGINE_CAPABILITY',n,p,`当前引擎不消费「${p}」的此种声明。`,'保留为草稿或改用本域已接通的门控、偏好或修正。',true);
  const words=n=>n?.kind==='list'?n.items.map(x=>xsmYamlScalar(x)):n?.kind==='scalar'?xsmYamlTokens(n.text,',，、').map(s=>s.trim()).filter(Boolean):[];
  const badEnum=(n,p,list=[])=>report('UNKNOWN_ENUM_VALUE',n,p,`「${p}」包含未识别的值。`,`请使用${list.length?'：'+list.slice(0,10).join('、'):'该字段的合法值'}。`);
  function enumValue(n,p,id,multi){
    const dict=xsmYamlLexicon.enums[id]?.read||{}, result=[];
    for(const token of multi?words(n):[xsmYamlScalar(n)]){
      if(id==='celestial'&&xsmYamlOwn(xsmYamlLexicon.enums.reservedCelestial.read,token)){reserved(n,p);continue;}
      if(!xsmYamlOwn(dict,token)){badEnum(n,p,Object.keys(dict));continue;}
      result.push(...(Array.isArray(dict[token])?dict[token]:[dict[token]]));
    }
    if(!result.length)return multi&&n.kind==='list'&&!n.items.length?[]:undefined;
    if(result.includes(null)){if(result.length>1){report('CONTRADICTORY_GATES',n,p,'不限不能和明确的选项同时声明。','仅写不限，或仅列允许项。');return undefined;}return null;}
    return multi?[...new Set(result)]:result[0];
  }
  function readInterval(n,p,s,slot=false){
    const invalid=()=>report('INVALID_AXIS_RANGE',n,p,'轴区间无效或超出允许范围。','使用合法的闭区间并核对允许范围。');
    const word=xsmYamlScalar(n),preset=slot&&xsmYamlOwn(xsmYamlLexicon.levels.slot,word)?xsmYamlLexicon.levels.slot[word]:null;
    let input=word??'',a,b,open=false;
    const textUnits=(n.kind==='list'?words(n).join(' '):input).match(/℃|°C|[%％]|时段|[天日槽]/g)||[];
    if(textUnits.some(u=>!(xsmYamlLexicon.units[s.unit]||[]).includes(u))){report('UNIT_MISMATCH',n,p,`「${p}」不接受该单位。`,s.unit==='celsius'?'用 ℃ 或 °C。':'环境指数用 0~100 的数字；摄氏读数使用「摄氏温度」。');return;}
    const clean=v=>String(v).replace(/℃|°C|[%％]/g,'').trim();input=clean(input);
    const match=re=>new RegExp(re).exec(input);
    if(preset)[a,b]=preset;
    else if(n.kind==='list'&&n.items.length===2){const vs=words(n).map(clean);if(vs.every(x=>new RegExp(`^${xsmYamlNumber}$`).test(x)))[a,b]=vs.map(Number);}
    else if(slot&&(open=Boolean(match(`^\\[\\s*(${xsmYamlNumber})\\s*[,，]\\s*(${xsmYamlNumber})\\s*\\)$`))))[,a,b]=match(`^\\[\\s*(${xsmYamlNumber})\\s*[,，]\\s*(${xsmYamlNumber})\\s*\\)$`).map(Number);
    else if(s.w3Axis&&match(`^[\\[(]\\s*(${xsmYamlNumber})\\s*[,，]\\s*(${xsmYamlNumber})\\s*[\\])]$`)){
      [,a,b]=match(`^[\\[(]\\s*(${xsmYamlNumber})\\s*[,，]\\s*(${xsmYamlNumber})\\s*[\\])]$`).map(Number);
    }else {
      const pair=match(`^(${xsmYamlNumber})\\s*(?:~|～|至|\\.\\.|[-–—])\\s*(${xsmYamlNumber})$`),lo=match(`^(?:>=|≥|不低于)\\s*(${xsmYamlNumber})$`)||match(`^(${xsmYamlNumber})\\+$`),hi=!slot&&match(`^(?:<=|≤|不高于)\\s*(${xsmYamlNumber})$`);
      if(pair){a=+pair[1];b=+pair[2];}else if(lo){a=+lo[1];if(!slot)b=s.range[1];}else if(hi){a=s.range[0];b=+hi[1];}
    }
    if(s.w3Axis&&(!Number.isFinite(a)||!Number.isFinite(b)||a>b||a<s.range[0]||b>s.range[1])){invalid();return;}
    if(!Number.isFinite(a)||b!==undefined&&!Number.isFinite(b)){report(slot?'SLOT_BOUNDS_INVALID':'INVALID_INTERVAL_SYNTAX',n,p,`「${p}」区间写法无效。`,slot?'例：45~88、[45,88) 或 >=88。':'例：30~79、[30,79] 或 >=65。');return;}
    if(b!==undefined&&a>b){report('INTERVAL_REVERSED',n,p,`「${p}」下限 ${a} 大于上限 ${b}。`,`若确需该范围，改为 ${b}~${a}。`);return;}
    const [min,max]=s.range;
    if(a<min||a>max||b!==undefined&&(b<min||b>max)){report('VALUE_OUT_OF_RANGE',n,p,`「${p}」须在 ${min}..${max} 内。`,`把上下限调整到 ${min}~${max}。`);a=Math.min(max,Math.max(min,a));if(b!==undefined)b=Math.min(max,Math.max(min,b));}
    if(slot&&b!==undefined&&a===b&&(b<155||open)){report('SLOT_BOUNDS_INVALID',n,p,'有界槽区间不能为空。','使上限大于下限，或改为单端阈值。');return;}
    if(slot)return {min:a,...(b!==undefined&&(b<155||open)?{max:b}:{}),closure:'[)'};
    return {min:a,max:b,closure:'[]'};
  }
  function number(n,p,s,delta=false){
    const raw=xsmYamlScalar(n), levels=xsmYamlLexicon.levels[s.levels],v=xsmYamlOwn(levels,raw)?levels[raw]:new RegExp(`^${xsmYamlNumber}$`).test(raw||'')?Number(raw):NaN;
    if(!Number.isFinite(v)){report(delta?'INVALID_MODIFIER_DELTA':'VALUE_OUT_OF_RANGE',n,p,`「${p}」需要有限${delta?'偏移':'数值'}。`,delta?'例：+8、-12 或适用的具名强度。':'输入有限数字。');return;}
    if(v<s.range[0]||v>s.range[1]||s.integer&&!Number.isSafeInteger(v)){report('VALUE_OUT_OF_RANGE',n,p,`「${p}」超出 ${s.range.join('..')} 或不是要求的整数。`,'调整为允许范围内的数值。');return;}return v;
  }
  function month(n,p){
    const vals=[];for(const word of words(n)){
      if(/^(?:全年|不限)$/.test(word))return null;
      const season=enumValueSilent(word,'season');if(season){const i='春夏秋冬'.indexOf(season);vals.push(i*3+1,i*3+2,i*3+3);continue;}
      const m=/^(\d+)\s*月?(?:\s*(?:~|～|至|-|\.\.)\s*(\d+)\s*月?)?$/.exec(word);
      if(!m||[m[1],m[2]??m[1]].some(x=>+x<1||+x>12)){report('VALUE_OUT_OF_RANGE',n,p,`「${word}」不是 1..12 的月份。`,'例：10~3月、[4,10] 或夏季。');continue;}
      const a=+m[1],b=+(m[2]??a);for(let i=a;;i=i%12+1){vals.push(i);if(i===b)break;}
    }return vals.length?[...new Set(vals)]:n.kind==='list'&&!n.items.length?null:undefined;
  }
  const enumValueSilent=(s,id)=>xsmYamlOwn(xsmYamlLexicon.enums[id]?.read,s)?xsmYamlLexicon.enums[id].read[s]:undefined;
  function geography(n,p,kind){
    const requested=words(n);if(requested.some(x=>/^(?:全大陆|全境|不限)$/.test(x))){
      if(requested.length!==1){report('CONTRADICTORY_GATES',n,p,'全域与具名地点不能同列。','仅写全域，或仅列出地点。');return {restricted:true,ids:[],unresolved:requested};}
      return {restricted:false,ids:[],unresolved:[]};
    }
    const ids=[],unresolved=[];for(const name of requested){const match=xsmYamlSpatial(name,kind,effectiveGeo);if(match.length===1)ids.push(match[0]);else{
      unresolved.push(name);const candidates=Object.values(kind==='region'?effectiveGeo?.regionById||{}:effectiveGeo?.subRegionById||{}).filter(r=>r.name.slice(0,2)===String(name).slice(0,2)).map(r=>r.name).slice(0,4);
      report('UNKNOWN_GEO_NAME',n,p,`地名「${name}」无法唯一识别。`,candidates.length?`可核对：${candidates.join('、')}。`:'使用地图中的有效名称、ID 或唯一别名。',true);
    }}return {restricted:requested.length>0,ids:[...new Set(ids)],unresolved};
  }
  function object(n,p,parent){
    if(n?.kind!=='map'){report('INVALID_YAML_SYNTAX',n,p,'此处需要键值映射。','用缩进键值或花括号映射。');return;}
    const out={},seen=new Map();for(const row of n.entries){const m=fields[parent];if(!xsmYamlOwn(m,row.key)){unknown(row,`${p}.${row.key}`,Object.keys(m||{}));continue;}
      const s=m[row.key],rp=`${p}.${row.key}`,v=read(row.value,rp,s,parent);if(v===undefined)continue;
      if(seen.has(s.key)){duplicate(row,rp,seen.get(s.key));continue;}seen.set(s.key,row);
      if(s.target.length)xsmYamlSet(out,s.target,internal(v,s));
    }return out;
  }
  function duplicate(n,p,first){report('DUPLICATE_AXIS_DECLARATION',n,p,`与第 ${first.line} 行「${first.key}」重复指向同一字段。`,'只保留一种拼写；首条合法声明继续生效。');}
  function internal(v,s){return s.kind==='interval'?[v.min,v.max]:['region','subregion'].includes(s.kind)?(v.ids.length?v.ids:null):v;}
  function read(n,p,s,parent){
    if(s.status==='reserved'){reserved(n,p);return;}
    switch(s.kind){
      case 'interval':return readInterval(n,p,s);
      case 'number':case 'delta':return number(n,p,s,s.kind==='delta');
      case 'entryRef':case 'entryRefs':{
        const single=s.kind==='entryRef';
        const refs=(single?[xsmYamlScalar(n)]:words(n)).map(entryReferenceToken);
        if(n.kind==='map'||refs.some(x=>!x)){badEnum(n,p);return;}
        return single?refs[0]:refs;
      }
      case 'text':return xsmYamlScalar(n)??(badEnum(n,p),undefined);
      case 'scheduleDate':case 'scheduleWeekday':case 'scheduleClock':case 'scheduleLegacy':{
        const raw=xsmYamlScheduleText(n,s.kind);
        if(!raw){
          report('INVALID_APPEAR_SCHEDULE',n,p,`「${p}」缺少有效时间表达式。`,s.kind==='scheduleClock'?'例如 [14:00, 16:00] 或 14:00-16:00。':s.kind==='scheduleWeekday'?'例如 周六、周日 或 星期一~星期五。':'例如 8月、11~1月 或 3月1日、6月1日（每月1–30日）。');
          return undefined;
        }
        const parsed=xsmYamlValidateSchedule(s.kind,raw);
        if(!parsed||!parsed.valid){
          report('INVALID_APPEAR_SCHEDULE',n,p,parsed?.error||`「${p}」格式无效。`,s.kind==='scheduleClock'?'例如 [14:00, 16:00] 或 14:00-16:00。':s.kind==='scheduleWeekday'?'例如 周六、周日 或 星期一~星期五。':'例如 8月、11~1月 或 3月1日、6月1日（每月1–30日）。');
          return undefined;
        }
        return raw;
      }
      case 'texts':return words(n).filter(x=>typeof x==='string');
      case 'enum':case 'enums':{
        const v=enumValue(n,p,s.enumId,s.kind==='enums');
        if(s.enumId==='weather'&&domain==='weather'&&(Array.isArray(v)?v:[v]).some(x=>x?.includes(':'))){badEnum(n,p,['暴雨','降雪','大风']);return;}
        if(domain==='creature'&&s.label==='偏好地貌'&&Array.isArray(v)){
          const terrain=v.map(x=>({steppe:'grassland',arctic:'snowfield',glacier:'snowfield',wetland:'swamp',ruins:'ruin',rainforest:'forest',canyon:'mountain',city:'citySquare',academy:'citySquare',port:'coast',high_altitude:'mountain'})[x]||x);
          const allowed=new Set(['forest','mountain','coast','desert','swamp','forge','battlefield','church','road','citySquare','hotspring','plain','grassland','farmland','snowfield','river','lake','ocean','oasis','volcano','ruin','cliff','cloudsea','mineral']);
          if(terrain.some(k=>!allowed.has(k)))reserved(n,p);return [...new Set(terrain.filter(k=>allowed.has(k)))];
        }
        if(domain==='creature'&&s.label==='活跃天气'&&Array.isArray(v))return v.map(k=>k==='sand'?'wind':k);
        return s.kind==='enums'&&Array.isArray(v)&&!v.length?null:v;
      }
      case 'bool':case 'global':{
        const token=xsmYamlScalar(n);const yes=['是','true','常驻全陆'].includes(token),no=['否','false'].includes(token);
        if(!yes&&!no){badEnum(n,p,['是','否']);return;}return s.kind==='global'?(yes?'always':null):yes;
      }
      case 'region':case 'subregion':return geography(n,p,s.kind);
      case 'regionMap':{
        if(n.kind!=='map'){badEnum(n,p);return;}
        const o={};for(const row of n.entries){const r=geography({kind:'scalar',text:row.key,line:row.line},`${p}.${row.key}`,'region');const id=r.ids[0];
          if(id&&xsmYamlOwn(effectiveGeo?.regionById,id)){const v=s.child==='months'?month(row.value,`${p}.${row.key}`):xsmYamlScalar(row.value);if(v!==undefined&&v!==null)o[id]=v;}
        }return o;
      }
      case 'months':return month(n,p);
      case 'weekdays':case 'festivals':{
        const accepted=s.kind==='weekdays'?'一二三四五六日'.split(''):[...new Set(Object.values(FESTIVALS))];const v=words(n).map(x=>String(x).replace(/^(?:星期|周)/,'').replace(/^天$/,'日'));
        if(v.some(x=>!accepted.includes(x)))badEnum(n,p,accepted);return [...new Set(v.filter(x=>accepted.includes(x)))];
      }
      case 'weatherPremise':{
        const list=words(n),condition=list.length===1?enumValueSilent(list[0],'condition'):undefined;
        if(['clear_cold','snow_or_cold','any'].includes(condition))return {condition,kinds:null};
        const kinds=enumValue(n,p,'weather',true);if(kinds?.some(k=>k.includes(':'))){badEnum(n,p,['暴雨','降雪']);return;}return kinds===undefined?undefined:{condition:'any',kinds:kinds?.length?kinds:null};
      }
      case 'phenoPeriod':{const v=enumValue(n,p,'period',true);if(v===null||v?.length===0)return false;if(v?.length===1&&v[0]==='night')return true;if(v!==undefined)reserved(n,p);return;}
      case 'flags':{const v=enumValue(n,p,s.enumId,false);if(v!==undefined)return Object.fromEntries(Object.keys(xsmYamlLexicon.enums[s.enumId].write).filter(k=>k!=='any').map(k=>[k,k===v]));return;}
      case 'object':return object(n,p,`${parent}.${s.label}`);
      case 'objects':case 'triggers':{
        const rows=n.kind==='list'?n.items:[n],out=[];for(const [i,row] of rows.entries()){
          const rp=`${p}[${i}]`,o=object(row,rp,`${parent}.${s.label}`);if(!o||!Object.keys(o).length)continue;
          if(s.kind==='objects'){out.push(o);continue;}
          const keys=Object.keys(o);if(keys.length!==1){badEnum(row,rp,[SKY_JUST_CLEARED_LABEL,'暗夜','基础天色','气候类型','天色与标签']);continue;}
          const type=keys[0],v=o[type];
          if(['justCleared','darkSky'].includes(type)&&v===true)out.push({type});else if(['baseKinds','climates'].includes(type)&&v?.length)out.push({type,[type]:v});
          else if(type==='baseAndTag'&&v.baseKinds?.length&&Boolean(v.regionTags?.length)!==Boolean(v.siteTags?.length))out.push({type,...v});else badEnum(row,rp);
        }return out.length?out:rows.length?undefined:[];
      }
      case 'duration':{
        const m=/^([+-]?\d+(?:\.\d+)?)\s*(时段|槽|日|天)?$/.exec(xsmYamlScalar(n)||'');
        if(!m){report('UNIT_MISMATCH',n,p,'持续时长单位不合法。','用整数时段、槽、天或日，如 2天。');return;}
        const v=+m[1]*(xsmYamlLexicon.units.duration[m[2]]||1);
        if(!Number.isSafeInteger(+m[1])||!Number.isSafeInteger(v)){report('DURATION_NOT_INTEGER',n,p,'持续必须使用整数。','例如 8时段或 2天。');return;}
        return number({kind:'scalar',text:String(v),line:n.line},p,{range:[1,32],integer:true});
      }
      case 'slots':case 'pulses':return slotRows(n,p,s.kind==='slots');
    }
  }
  function slotRows(node,p,gates){
    const rows=node.kind==='map'?node.entries:node.kind==='list'?node.items.flatMap((n,i)=>{
      if(n.kind!=='map'){badEnum(n,`${p}[${i}]`);return [];}
      const t=n.entries.find(r=>r.key==='目标'||r.key==='槽位');return t?[{key:xsmYamlScalar(t.value),line:n.line,value:{...n,entries:n.entries.filter(r=>r!==t)}}]:n.entries;
    }):[];
    if(node.kind==='scalar'){badEnum(node,p);return;}
    const out=[],seen=new Map();for(const row of rows){const rp=`${p}.${row.key}`,slot=enumValueSilent(row.key,'slot');if(!slot){unknown(row,rp,Object.values(xsmYamlLexicon.enums.slot.write));continue;}
      let n=row.value;
      if(gates&&n.kind==='map'){
        const q=n.entries.find(r=>r.key==='区间');for(const other of n.entries)if(other!==q){if(other.key==='权重')reserved(other,`${rp}.权重`);else unknown(other,`${rp}.${other.key}`,['区间']);}
        if(!q){badEnum(n,`${rp}.区间`);continue;}n=q.value;
      }
      const v=gates?readInterval(n,rp,{range:[0,155],unit:'index'},true):number(n,rp,{range:[-1,1],levels:'pulse'},true);if(v===undefined)continue;
      if(seen.has(slot)){duplicate(row,rp,seen.get(slot));continue;}seen.set(slot,row);out.push({slot,value:v});
    }return out.length||!rows.length?out:undefined;
  }
  const pending=[];
  function push(row,parent,fieldPath,fallback=false){
    const table=fields[parent],s=xsmYamlOwn(table,row.key)?table[row.key]:undefined;
    if(!s){if(!parent&&xsmYamlNewEntity.has(row.key))reserved(row,fieldPath);else if(parent)unknown(row,fieldPath,Object.keys(table||{}));return;}
    const v=read(row.value,fieldPath,s,parent);
    pending.push({space:spaces[parent],key:s.key,target:s.target,fieldPath,line:row.line,value:v??null,status:s.status==='reserved'?'reserved':v===undefined?'invalid':'valid',spec:s,fallback,...(row.dossier?{dossier:true}:{})});
  }
  const dossierGeo={};
  if(parsed.w3)xsmYamlNormalizeW3(parsed.ast.flatMap(root=>root.entries),domain,effectiveGeo,{
    report,unknown,readInterval,emit:(row,space,key,target,value,fieldPath=row.key)=>pending.push({
      space,key,target,fieldPath,line:row.line,value:value??null,status:value===undefined?'invalid':'valid',w3:true
    })
  });
  else for(const root of parsed.ast)for(const row of root.entries){
    if(row.dossier){
      const {geo,fields: specs}=xsmYamlLexicon.weatherDossier;
      const target=geo.includes(row.key)?['geo','dossierScope']:specs[row.key];
      const addDossier=(key,path,value,line=row.line)=>pending.push({space:path[0]==='tier'||path[0]==='icon'?'entity':'gate',
        key,target:path,fieldPath:line===row.line?row.key:`${row.key}.${key}`,line,value:value??null,status:value===undefined?'invalid':'valid',fallback:true,dossier:true});
      const text=words(row.value).join('、');
      if(target[1]==='dossierScope'){
        dossierGeo[row.key]=text;
        addDossier(row.key,[],text);
      }else if(target[0]==='tier'||target[0]==='icon'){
        push(row,'',row.key,true);
      }else if(row.key==='三维约束'){
        if(row.value.kind!=='map'){if(!/^(?:无|不限)?$/.test(text))badEnum(row,row.key);continue;}
        for(const child of row.value.entries){
          const spec=fields.环境条件?.[child.key];
          if(spec?.kind!=='interval'||spec.target[0]!=='axes'){unknown(child,`${row.key}.${child.key}`,['寒暑','水汽','魔力','摄氏度']);continue;}
          addDossier(spec.key,spec.target,readInterval(child.value,`${row.key}.${child.key}`,spec),child.line);
        }
      }else if(row.key==='时令'){
        const m=poolAdmMonths(text);
        if(!m.valid)badEnum(row,row.key,['全年皆可','3月','3~5月']);
        addDossier('适用月份',target,m.allowedMonths);
        addDossier('排除月份',['time','excludedMonths'],m.excludedMonths);
        addDossier('月份有效',['time','monthsValid'],m.valid);
      }else if(row.key==='触发时段'){
        const p=poolAdmPeriods(text);
        if(!p.valid)badEnum(row,row.key,['昼夜皆可','清晨','正午','黄昏','夜晚']);
        addDossier(row.key,target,p.allowedPeriods);
        addDossier('时段有效',['time','periodsValid'],p.valid);
      }else if(row.key==='天色前提'){
        addDossier(row.key,target,poolAdmParseSky(text));
      }else if(row.key==='出现地貌'){
        addDossier(row.key,target,[...new Set(words(row.value).map(biomeLexResolve).filter(Boolean))]);
      }
      continue;
    }
    const section=xsmYamlOwn(xsmYamlLexicon.sections,row.key)?xsmYamlLexicon.sections[row.key]:undefined;
    if(!section){
      if(xsmYamlOwn(xsmYamlFlat,row.key)){
        const parent=row.key==='稀有权重'||row.key==='现象组'?'抽选调度':'环境条件',key=xsmYamlFlat[row.key];
        if(xsmYamlOwn(fields[parent],key)&&!(row.key==='安全度'&&domain==='weather'))push({...row,key},parent,row.key,true);
      }else push(row,'',row.key);
      continue;
    }
    if(section==='跨槽余波'||section==='伴生修正'){
      const aftermath=section==='跨槽余波',target=[aftermath?'crossTickEffects':'companion_pull'];
      if(domain!==(aftermath?'phenology':'creature')){reserved(row,row.key);continue;}
      const v=row.value, rules=v.kind==='list'?v.items:v.kind==='map'?v.entries.some(x=>x.key==='目标')?[v]:v.entries.map(e=>({kind:'map',line:e.line,entries:[{key:'目标',line:e.line,value:{kind:'scalar',line:e.line,text:e.key}},...(e.value.entries||[])]})):[];
      if(!aftermath&&rules.length!==1&&rules.length){reserved(row,row.key);continue;}
      if(v.kind==='scalar'){badEnum(row,row.key);continue;}
      const values=[];for(const [i,rule] of rules.entries()){
        const rp=`${row.key}[${i}]`,o=object(rule,rp,section);if(!o)continue;
        const t=rule.entries?.find(x=>x.key==='目标')||rule;
        const axis=enumValueSilent(o.axis,aftermath?'aftermath':'companion');
        if(!axis){if(enumValueSilent(o.axis,'axis')||enumValueSilent(o.axis,'retiredAxis')||o.axis==='严寒')reserved(t,`${rp}.目标`);else badEnum(t,`${rp}.目标`);continue;}
        if(!aftermath&&Math.abs(o.offset)>20){reserved(rule.entries.find(x=>x.key==='偏移')||rule,`${rp}.偏移`);continue;}
        if(!Number.isFinite(o.offset)||aftermath&&!Number.isSafeInteger(o.duration)){if(!rule.entries.some(x=>x.key==='偏移')||aftermath&&!rule.entries.some(x=>x.key==='持续'))badEnum(rule,rp,['目标','偏移',...(aftermath?['持续']:[])]);continue;}
        values.push({axis,offset:o.offset,...(aftermath?{duration:o.duration}:{})});
      }
      if(values.length||!rules.length)pending.push({space:spaces[section],key:section,target,fieldPath:row.key,line:row.line,value:aftermath?values:values[0]??null,status:'valid',spec:{kind:'raw'}});
      continue;
    }
    if(!fields[section]){reserved(row,row.key);continue;}
    if(row.value.kind!=='map'){badEnum(row,row.key,Object.keys(fields[section]));continue;}
    for(const child of row.value.entries)push(child,section,`${row.key}.${child.key}`);
  }
  if(Object.keys(dossierGeo).length){
    const source=pending.find(i=>xsmYamlLexicon.weatherDossier.geo.includes(i.key));
    pending.push({...source,key:'天象地域并集',target:['geo','dossierScope'],value:poolAdmParseGeo(dossierGeo,effectiveGeo)});
  }
  const seen=new Map(),higher=new Set(pending.filter(i=>!i.fallback&&i.status==='valid').map(i=>`${i.space}/${i.key}`));
  for(const {spec,fallback,...i} of pending){
    if(fallback&&higher.has(`${i.space}/${i.key}`))continue;
    const key=`${i.space}/${i.key}`;
    if(seen.has(key)&&i.status==='valid'){duplicate(i,i.fieldPath,seen.get(key));i.status='invalid';}if(i.status==='valid')seen.set(key,i);
    items.push(i);
  }
  return {version:1,domain,items,diagnostics:xsmYamlOrdered(diagnostics),
    ...(parsed.w3?{sourceLayer:1,protocol:xsmYamlProtocols[domain]||'custom-rules'}:{})};
}

function validateXsmIR(ir){
  const diagnostics=[...ir.diagnostics],patch={},d=ir.domain;
  const valid=ir.items.filter(i=>i.status==='valid');
  const at=label=>valid.find(i=>i.key===label);
  const warn=(i,msg)=>diagnostics.push(xsmYamlWarn('UNIMPLEMENTED_ENGINE_CAPABILITY',i.line,i.fieldPath,msg,'改用当前域已接通的单项声明，或保留原文等待引擎支持。'));
  let geoDenied=false;
  const groups={};
  const contradiction=(i,message)=>diagnostics.push(xsmYamlDiagnostic('CONTRADICTORY_GATES',i.line,i.fieldPath,message,'移除冲突约束。'));
  let geoScope;
  for(const i of valid){
    const v=i.value,k=i.key;
    if((k==='全局显现'&&v==='always'||k==='抽选通道'&&v==='global_fixed')&&valid.some(j=>j.space==='gate'&&!['星穹条件','适用大区','全域大区','排除大区'].includes(j.key))){
      warn(i,'固定全陆广播不执行这些普通门控；已忽略固定广播请求。');continue;
    }
    if(d==='weather'&&!i.dossier&&!i.w3&&(at('天象层级')?.value||ir.tier)==='disaster'&&i.space==='gate'&&!['适用大区','全域大区','适用子区','排除大区','排除子区'].includes(k)){warn(i,'宿主强制灾厄不执行常规概率门控。');continue;}
    if(k==='伴生修正'&&v&&(at('生态位阶')?.value||ir.authorityTier)!=='apex_sovereign'){warn(i,'仅霸主尊位能生产同轮伴生偏移。');continue;}
    if(i.w3&&k==='地理范围'){
      geoScope=v;
      geoDenied=Boolean(v.unresolved.length&&!v.regionIds.length&&!v.subRegionIds.length&&!v.places.some(place=>place.parents.length));
      // Free-form places can still match by name within a valid authored scope.
      if(geoDenied)diagnostics.push(xsmYamlDiagnostic('UNKNOWN_GEO_NAME',i.line,i.fieldPath,
        `地理范围无法解析：${v.unresolved.join('、')}。`,'改用唯一有效的大区、子区或地标名称。'));
      if((!v.unrestricted&&v.wholeRegionIds.some(id=>v.excludedRegionIds.includes(id)))||v.subRegionIds.some(id=>v.excludedSubRegionIds.includes(id)))
        contradiction(i,'地理范围同时允许并排除了同一地点。');
    }
    if(i.w3&&k==='时令'&&v.allowedMonths.some(month=>v.excludedMonths.includes(month)))contradiction(i,'时令同时允许并排除了同一月份。');
    if(i.w3&&k==='天色前提'){
      const singletons=v.filter(group=>group.length===1).map(group=>group[0]);
      if(singletons.some(a=>singletons.some(b=>a.kind===b.kind&&a.value===b.value&&a.not!==b.not)))
        contradiction(i,'天色前提同时要求并排除了同一条件。');
    }
    if(!i.target.length)continue;
    if(v&&typeof v==='object'&&v.closure==='[]'){
      if(d==='phenology'&&i.target[0]==='safetyMin'){patch.safetyMin=v.min;patch.safetyMax=v.max;}
      else {
        const before=i.w3&&i.target[0]==='plantAxisGate'&&xsmYamlGet(patch,i.target);
        const range=before?[Math.max(before[0],v.min),Math.min(before[1],v.max)]:[v.min,v.max];
        if(range[0]>range[1])contradiction(i,'同一轴的两个范围不相交。');
        xsmYamlSet(patch,i.target,range);
      }
    }else if(v&&xsmYamlOwn(v,'restricted')&&Array.isArray(v.ids)){
      if(['适用大区','适用子区','全域大区'].includes(k)&&v.restricted&&!v.ids.length)geoDenied=true;
      xsmYamlSet(patch,i.target,v.ids.length?v.ids:[]);
    }else if(d==='weather'&&k==='前置天气'){
      xsmYamlSet(patch,['sky','weatherCondition'],v.condition);xsmYamlSet(patch,i.target,v.kinds);
    }else if(d==='phenology'&&['前置天气','前置天象'].includes(k)){
      groups[k==='前置天气'?'weather':'special']=k==='前置天气'?(v||[]):v.map(x=>`name:${x}`);
    }else if(d==='phenology'&&k==='排除天气'){
      xsmYamlSet(patch,i.target,(v||[]).filter(s=>!s.includes(':')));xsmYamlSet(patch,['conditions','excludeWeather'],(v||[]).filter(s=>s.includes(':')));
    }else if(d==='phenology'&&!i.w3&&i.target[0]==='nightOnly'){
      if(!at('仅限夜间')||k==='仅限夜间'){patch.nightOnly=v;xsmYamlSet(patch,['conditions','nightOnly'],v);}
    }else if(k==='槽位门限')xsmYamlSet(patch,i.target,v.map(({slot,value:{min,max}})=>({slot,stage:min>=88?'high':'custom',min,...(max!==undefined?{max}:{})})));
    else if(k==='槽位推力')xsmYamlSet(patch,i.target,Object.fromEntries(v.map(x=>[x.slot,x.value])));
    else if(['冷暖底限','水域依赖'].includes(k))patch.ecologicalProfile={...patch.ecologicalProfile,...v};
    else xsmYamlSet(patch,i.target,v);
  }
  if(d==='phenology'&&Object.keys(groups).length)xsmYamlSet(patch,['conditions','weatherGroups'],[groups.weather,groups.special].filter(x=>x?.length));
  if(d==='phenology'&&at('适用月份')){patch.seasons=[];patch.excludedMonths=[];}
  if(d==='weather'&&at('前置天气')&&at('天气前提'))patch.sky.weatherCondition=at('天气前提').value;
  for(const [a,b] of [['适用大区','排除大区'],['全域大区','排除大区'],['适用子区','排除子区'],['前置天气','排除天气'],['前置天象','互斥天象']]){
    const p=at(a),q=at(b);if(!p||!q)continue;
    const values=v=>Array.isArray(v)?v:v?.ids||v?.kinds||[];
    const comparable=x=>a==='前置天象'?x.replace(/^weather:(?=[\w-]+$)/,''):x;
    const excluded=new Set(values(q.value).map(comparable));
    const overlap=values(p.value).filter(x=>excluded.has(comparable(x)));
    if(overlap.length){const last=p.line>q.line?p:q;diagnostics.push(xsmYamlDiagnostic('CONTRADICTORY_GATES',last.line,last.fieldPath,`「${a}」与「${b}」含相同值。`,'移除重复的允许或排除值；运行时保留两道限制。'));}
  }
  if(at('仅限夜间')&&at('触发时段')&&at('仅限夜间').value!==at('触发时段').value){const i=at('触发时段');diagnostics.push(xsmYamlDiagnostic('CONTRADICTORY_GATES',i.line,i.fieldPath,'触发时段与仅限夜间不一致。','删除一项或统一为夜间。'));}
  if(ir.sourceLayer===1&&d==='creature'&&patch.ecologicalProfile)patch.ecologicalProfile.preferences??={};
  if(ir.sourceLayer===1&&d==='plant'){
    const axes=patch.plantAxisGate?.axes||{};
    patch.plantAxisGate={valid:!diagnostics.some(diag=>diag.severity==='error'&&/^(?:三维约束|三维偏好)(?:\.|$)/.test(diag.fieldPath)),axes};
  }
  return {ir,patch,geoDenied,diagnostics:xsmYamlOrdered(diagnostics),...(geoScope?{geoScope}:{})};
}

function xsmYamlLeafRecords(validated){
  const {ir,patch}=validated,out={};
  for(const item of ir.items){
    if(item.status!=='valid')continue;
    if(item.w3&&item.key==='地理范围')out.geoScope={layer:1,line:item.line,fieldPath:item.fieldPath};
    if(!item.target.length)continue;
    const paths=[item.target];
    if(item.key==='安全度'&&ir.domain==='phenology')paths.push(['safetyMax']);
    if(item.key==='前置天气'&&ir.domain==='weather')paths.push(['sky','weatherCondition']);
    if(item.key==='触发时段'&&ir.domain==='weather')paths.push(['time','allowedPeriods']);
    if(item.key==='适用大区'&&ir.domain==='weather')paths.push(['geo','allowedRegions']);
    if(!item.w3&&item.target[0]==='nightOnly')paths.push(['conditions','nightOnly']);
    if(['冷暖底限','水域依赖'].includes(item.key))paths.splice(0,1,...Object.keys(item.value).map(k=>['ecologicalProfile',k]));
    if(item.key==='排除天气'&&ir.domain==='phenology')paths.push(['conditions','excludeWeather']);
    const record=(value,path)=>{
      if(value===undefined)return;
      if(value&&typeof value==='object'&&!Array.isArray(value)){for(const [k,v] of Object.entries(value))record(v,[...path,k]);}
      else out[path.join('.')]={layer:item.w3?1:3,line:item.line,fieldPath:item.fieldPath};
    };
    for(const path of paths)record(xsmYamlGet(patch,path),path);
  }
  if(ir.sourceLayer===1&&patch.plantAxisGate){
    const first=ir.items.find(item=>item.target[0]==='plantAxisGate')||validated.diagnostics.find(diag=>/^三维(?:约束|偏好)/.test(diag.fieldPath));
    if(first)out['plantAxisGate.valid']={layer:1,line:first.line,fieldPath:first.fieldPath};
  }
  return out;
}

function mergeThreeLayerRules(inferred,legacy,validated){
  const {patch,ir}=validated,isDossier=ir.sourceLayer===1;
  const rule=xsmYamlMerge(inferred,...(isDossier?[patch,legacy]:[legacy,patch])),diagnostics=[...validated.diagnostics];
  const conflictReported=new Set();
  for(const [path,item] of Object.entries(xsmYamlLeafRecords(validated))){
    const keys=path.split('.'),before=xsmYamlGet(legacy,keys),after=xsmYamlGet(patch,keys);
    const identity=`${item.line}:${item.fieldPath}`;
    if(item.layer===3&&before!==undefined&&after!==undefined&&!xsmYamlEqual(before,after)&&!conflictReported.has(identity)){
      conflictReported.add(identity);diagnostics.push(xsmYamlWarn('LEGACY_BLOCK_OVERRIDDEN',item.line,item.fieldPath,'正文自然 YAML 覆盖了旧规则块中的同名声明。','保留两个格式，或确认后显式选择单一输出格式。'));
    }
  }
  if(!isDossier&&ir.domain==='phenology'&&xsmYamlOwn(patch.conditions,'weatherGroups')){
    const naturalItems=validated.ir.items.filter(i=>i.status==='valid');
    const source=xsmYamlMerge(inferred,legacy).conditions?.weatherGroups||[];
    const existing=source.filter(row=>{
      const special=Array.isArray(row)&&row.every(v=>typeof v==='string'&&v.startsWith('name:'));
      return !naturalItems.some(i=>i.key===(special?'前置天象':'前置天气'));
    });
    rule.conditions.weatherGroups=[...existing,...patch.conditions.weatherGroups];
    if(naturalItems.some(i=>i.key==='前置天气')){rule.conditions.requireRainOrSunshower=false;rule.requireRainOrSunshower=false;}
  }
  return {rule,diagnostics:xsmYamlOrdered(diagnostics)};
}
function compileXsmNaturalYaml(rawContent,domain,effectiveGeo,context){
  const split=splitEntrySections(rawContent,domain),ir=normalizeToXsmIR(parseSafeNaturalYaml(split),domain,effectiveGeo);
  const validated=validateXsmIR({...ir,...context});
  const diagnostics=xsmYamlOrdered(validated.diagnostics);
  return {split,...validated,diagnostics,hasErrors:diagnostics.some(d=>d.severity==='error'),sourceMap:xsmYamlLeafRecords(validated)};
}

// W3 is a dossier dialect: only known rule fields are selected from the card.
// Preserve flat prose and legacy predicates; send structured children through the YAML parser.
const xsmW3Fields={
  terrain:['出现地貌','栖息地貌','栖息地','常见地带'], months:['时令','适用月份','适用月份范围'],
  periods:['出现时段','触发时段','活动时段','显现时机','时段'], sky:['天色前提'],
  geo:['出现大区','适用大区','出现子区','适用子区','出现城市/区域','常见地带','显现地带','排除大区','排除子区','排除城市/区域','排除地点'],
  weather:['天象层级','气象层级','气象图标','图标','三维约束','出现日期','星期','时刻','出现时间'],
  phenology:['现象分类','现象性质','现象烈度','现象归卷','关联趋势','出现日期','星期','时刻','出现时间','现象组'],
  creature:['作息偏好','三维偏好','体型档位','食性角色','社会习性'],
  resource:['稀有权重','基础权重','权重','来源生物','关联来源','影响','品质与层级'],
  plant:['植物分类','三维约束','三维偏好'], material:['材料分类']
};
const xsmW3Axes={
  weather:{寒暑:'temp',水汽:'moist',魔力:'magic',摄氏度:'celsius'},
  creature:{生境安全:'safety',野外安全:'safety',魔力浓度:'mana',魔力:'mana',气候剧烈:'intensity',气候烈度:'intensity'},
  plant:{寒暑:'temperature',水汽:'moisture',魔力:'mana',魔力浓度:'mana',摄氏度:'celsius',安全:'safety',安全度:'safety',
    生境安全:'habitatSafety',野外安全:'habitatSafety',气候剧烈:'intensity',气候烈度:'intensity'}
};
function xsmYamlW3Sections(dossier,domain){
  const keys=new Set(['terrain','months','periods','sky','geo',domain,...(['plant','material'].includes(domain)?['resource']:[])].flatMap(k=>xsmW3Fields[k]||[]));
  const rows=dossier?.recordList||Object.entries(dossier?.fields||{}).map(([key,text])=>({...dossier?.records?.[key],key,text}));
  return rows.filter(row=>keys.has(row.key)).map(row=>{
    const {key,line=1}=row,text=String(row.text??'').trim();
    if(!['三维约束','三维偏好'].includes(key)||!text||/^(?:无|不限)$/.test(text))return {key,line,text:`${key}:`,w3Literal:text};
    // For actual dossier blocks keep the original line offsets (including blank lines).
    // W3 also accepts a same-line first pair and semicolons in plant axis fields.
    const raw=row.rawText??`${key}: ${text}`;
    const lines=raw.trimStart().replace(/^[^:：]+[:：][ 	]*/,'').split(/\r?\n/);
    const inline=lines[0].trim().normalize('NFKC');
    if(inline.startsWith('{')&&lines.length===1)return {key,line,text:`${key}: ${inline}`};
    const indent=Math.min(...lines.slice(1).filter(s=>s.trim()&&!/^\s*#/.test(s)).map(s=>/^[ \t]*/.exec(s)[0].length));
    const pairs=lines.flatMap((value,i)=>{
      if(!value.trim())return [];
      const pad=/^[ \t]*/.exec(value)[0];
      const prefix=pad.includes('\t')?pad:' '.repeat(2+(i&&Number.isFinite(indent)?Math.max(0,pad.length-indent):0));
      const content=value.trim().normalize('NFKC');
      return (domain==='plant'?xsmYamlTokens(content,';'):[content]).map(part=>({text:prefix+part.trim(),line:line+i}));
    });
    return {key,line,text:[`${key}:`,...pairs.map(row=>row.text)].join('\n'),w3LineMap:pairs.map(row=>row.line)};
  });
}

function xsmYamlNormalizeW3(rows,domain,effectiveGeo,{report,unknown,readInterval,emit}){
  const fields=Object.fromEntries(rows.filter(row=>!['三维约束','三维偏好'].includes(row.key)).map(row=>[row.key,xsmYamlScalar(row.value)]));
  const first=(...keys)=>keys.map(key=>rows.find(row=>row.key===key&&xsmYamlScalar(row.value))).find(Boolean);
  const text=row=>xsmYamlScalar(row?.value)||'';
  const words=value=>String(value||'').split(/[、，,；;\/／+和及]/).map(x=>x.trim()).filter(Boolean);
  const enumValue=(row,map)=>xsmYamlGet(map,[words(text(row))[0]]);
  const terrain=row=>[...new Set(words(text(row)).map(biomeLexResolve).filter(Boolean))];
  const put=(row,key,target,value,space='entity')=>{if(row&&value!==undefined)emit(row,space,key,target,value);};
  const terrainRow=first(...xsmW3Fields.terrain), ids=terrain(terrainRow);
  if(ids.length)put(terrainRow,'地貌',['biomeIds'],ids,'gate');
  const months=first(...xsmW3Fields.months),periods=first(...xsmW3Fields.periods),sky=first(...xsmW3Fields.sky);
  emit(months||{key:'时令',line:1},'gate','时令',['monthSpec'],poolAdmMonths(text(months)));
  emit(periods||{key:'触发时段',line:1},'gate','触发时段',['periodSpec'],poolAdmPeriods(text(periods)));
  if(sky){
    const groups=poolAdmParseSky(text(sky));
    put(sky,'天色前提',['skyGroups'],groups,'gate');
    if(domain==='weather'&&groups.some(group=>group.every(atom=>!atom.not&&atom.value===SKY_JUST_CLEARED_LABEL)))
      put(sky,SKY_JUST_CLEARED_LABEL,['requireJustCleared'],true,'gate');
  }
  const geo=poolAdmParseGeo(fields,effectiveGeo);
  if(geo.declared)emit(first(...xsmW3Fields.geo)||rows.find(row=>xsmW3Fields.geo.includes(row.key)),'gate','地理范围',[],geo);
  for(const row of rows.filter(row=>['三维约束','三维偏好'].includes(row.key))){
    if(row.value.kind==='scalar'&&/^(?:无|不限)?$/.test(text(row)))continue;
    const axes=xsmW3Axes[domain];
    if(row.value.kind!=='map'){report('INVALID_AXIS_RANGE',row,row.key,'轴约束必须是键值映射。','例：寒暑: [0, 50]。');continue;}
    for(const child of row.value.entries){
      const axis=xsmYamlGet(axes,[child.key]),path=`${row.key}.${child.key}`;
      if(!axis){unknown(child,path,Object.keys(axes));continue;}
      const celsius=axis==='celsius';
      const value=readInterval(child.value,path,{w3Axis:true,unit:celsius?'celsius':'index',range:celsius||domain==='creature'?[-Infinity,Infinity]:[0,100]});
      const target=domain==='plant'?['plantAxisGate','axes',axis]:domain==='creature'?['ecologicalProfile','preferences',axis]:['axes',axis];
      emit(child,domain==='creature'?'preference':'gate',`${row.key}.${axis}`,target,value,path);
    }
  }
  if(domain==='weather'){
    const tier=first('天象层级','气象层级'),icon=first('气象图标','图标');
    put(tier,'天象层级',['tier'],enumValue(tier,WEATHER_TIER_CODES));
    put(icon,'图标',['iconLabel'],text(icon));
    const appearDateRow=first('出现日期'),appearWeekdayRow=first('星期'),appearClockRow=first('时刻'),appearTimeRow=first('出现时间');
    for(const [row,label,targetKey,kind,tip] of [
      [appearDateRow,'出现日期','appearDateText','scheduleDate','例如 8月、11~1月 或 3月1日、6月1日（每月1–30日）。'],
      [appearWeekdayRow,'星期','appearWeekdayText','scheduleWeekday','例如 周六、周日 或 星期一~星期五。'],
      [appearClockRow,'时刻','appearClockText','scheduleClock','例如 [14:00, 16:00] 或 14:00-16:00。'],
      [appearTimeRow,'出现时间','appearTimeText','scheduleLegacy','建议拆分为「出现日期」「星期」「时刻」字段。']
    ]){
      const val=text(row);
      if(!row||!val)continue;
      const parsed=xsmYamlValidateSchedule(kind,val);
      if(!parsed||!parsed.valid){
        report('INVALID_APPEAR_SCHEDULE',row,label,parsed?.error||`「${label}」格式无效。`,tip);
      }else{
        put(row,label,['time',targetKey],val,'gate');
      }
    }
  }else if(domain==='phenology'){
    const valence=first('现象分类','现象性质'),severity=first('现象烈度'),volume=first('现象归卷'),trend=first('关联趋势'),
      appearDateRow=first('出现日期'),appearWeekdayRow=first('星期'),appearClockRow=first('时刻'),appearTimeRow=first('出现时间'),groupRow=first('现象组');
    put(valence,'现象分类',['valence'],enumValue(valence,PHENO_VALENCE_CODES));
    put(severity,'现象烈度',['severity'],xsmYamlGet(PHENO_SEVERITY_CODES,[text(severity)]));
    put(volume,'现象归卷',['volume'],text(volume));
    for(const [row,label,targetKey,kind,tip] of [
      [appearDateRow,'出现日期','appearDateText','scheduleDate','例如 8月、11~1月 或 3月1日、6月1日（每月1–30日）。'],
      [appearWeekdayRow,'星期','appearWeekdayText','scheduleWeekday','例如 周六、周日 或 星期一~星期五。'],
      [appearClockRow,'时刻','appearClockText','scheduleClock','例如 [14:00, 16:00] 或 14:00-16:00。'],
      [appearTimeRow,'出现时间','appearTimeText','scheduleLegacy','建议拆分为「出现日期」「星期」「时刻」字段。']
    ]){
      const val=text(row);
      if(!row||!val)continue;
      const parsed=xsmYamlValidateSchedule(kind,val);
      if(!parsed||!parsed.valid){
        report('INVALID_APPEAR_SCHEDULE',row,label,parsed?.error||`「${label}」格式无效。`,tip);
      }else{
        put(row,label,[targetKey],val,'gate');
      }
    }
    if(groupRow&&text(groupRow)&&!/^(?:无|不限|none|-|—)$/i.test(text(groupRow)))put(groupRow,'现象组',['phenologyGroup'],text(groupRow),'pool');
    const gates=[],seen=new Set();
    for(const clause of text(trend).normalize('NFKC').split(/[+\/]/).map(x=>x.trim()).filter(Boolean)){
      if(/^(?:无|不限)$/.test(clause))continue;
      const [,label,range]=/^([^·\s(]+)\s*(?:·\s*)?(.*)$/.exec(clause)||[];
      const slot=xsmYamlGet(PHENO_SLOT_DOSSIER_CODES,[label]);
      if(!slot){unknown(trend,`关联趋势.${label||clause}`,Object.keys(PHENO_SLOT_DOSSIER_CODES));continue;}
      const value=readInterval({kind:'scalar',text:range,line:trend.line},`关联趋势.${label}`,{w3Axis:true,unit:'index',range:[0,155]});
      if(!value)continue;
      if(seen.has(slot)){report('DUPLICATE_AXIS_DECLARATION',trend,`关联趋势.${label}`,'同一槽位已声明。','每个槽位仅写一次。');continue;}
      seen.add(slot);gates.push({slot,stage:'custom',min:value.min,max:value.max});
    }
    if(gates.length)put(trend,'关联趋势',['slotGates'],gates,'gate');
    const weather=words(text(sky)).map(x=>xsmYamlGet(SKY_DOSSIER_WEATHER_CODES,[x])).filter(Boolean);
    if(weather.length)put(sky,'前置天气组',['conditions','weatherGroups'],[weather],'gate');
    const timing=first('触发时段');if(/夜/.test(text(timing)))put(timing,'夜间条件',['nightOnly'],true,'gate');
  }else if(domain==='creature'){
    const schedule=first('作息偏好'),value=enumValue(schedule,{夜行:'night',昼行:'day',全天:'',不限:''});
    const preference=first('栖息地貌','出现地貌'),biomeIds=terrain(preference);
    if(value||value===''&&(biomeIds.length||rows.some(row=>row.key==='三维偏好'&&row.value.kind==='map')))
      put(schedule,'作息偏好',['ecologicalProfile','schedule'],value,'preference');
    if(biomeIds.length)put(preference,'偏好地貌',['ecologicalProfile','biomeIds'],biomeIds,'preference');
    for(const [label,target,map] of [
      ['体型档位','sizeClass',{微型:'tiny',小型:'tiny',中型:'medium',常规:'medium',大型:'large',巨型:'colossal',超巨型:'colossal'}],
      ['食性角色','trophicRole',{草食:'herbivore',植食:'herbivore',掠食:'predator',肉食:'predator',杂食:'omnivore'}],
      ['社会习性','sociality',{独居:'solitary',群居:'pack_herd',集群:'pack_herd',迁徙:'migratory'}]
    ]){const row=first(label);put(row,label,[target],enumValue(row,map));}
  }else if(domain==='plant'||domain==='material'){
    for(const [target,keys] of Object.entries({monthsText:xsmW3Fields.months,periodsText:['触发时段','时段'],terrainText:['出现地貌','栖息地貌'],
      geoText:xsmW3Fields.geo.slice(0,7),...(effectiveGeo?{regionText:['出现大区','适用大区'],subRegionText:['出现子区','适用子区']}:{}),
      sourceCreature:['来源生物','关联来源'],impactText:['影响'],category:[domain==='plant'?'植物分类':'材料分类'],grade:['品质与层级']})){
      const row=first(...keys);put(row,target,[target],text(row));
    }
    const weight=first('稀有权重','基础权重','权重');put(weight,'基础权重',['baseWeight'],poolAdmResourceWeight(text(weight)),'pool');
  }
}

function w3CompileRules(dossier,domain,effectiveGeo){
  const parsed=parseSafeNaturalYaml({sections:xsmYamlW3Sections(dossier,domain)});
  const ir=normalizeToXsmIR({...parsed,w3:true},domain,effectiveGeo);
  const validated=validateXsmIR(ir),merged=mergeThreeLayerRules({}, {},validated);
  return {...validated,patch:merged.rule,diagnostics:merged.diagnostics,sourceMap:xsmYamlLeafRecords(validated),
    hasErrors:merged.diagnostics.some(d=>d.severity==='error')};
}
function xsmFailClosedAdmission(admission,reason='xsm_rule_error'){
  if(!admission)return admission;
  return Object.freeze({...admission,poolEligible:false,reason,badgeText:'规则错误 · 不进入随机池'});
}
function stripXsmRuleSectionsForProse(rawContent,domain){
  return splitEntrySections(rawContent,domain).narrativeBody.replace(LORE_IMAGE_BLOCK_RE, '').replace(/<%#[\s\S]*?%>/g,'');
}

function xsmYamlComparable(domain,rule){
  const out=xsmYamlMerge(rule);
  if(domain==='weather'){
    if(out.geo&&xsmYamlEqual(out.geo.allowedRegions,out.geo.regionIds))delete out.geo.allowedRegions;
    if(out.time&&xsmYamlEqual(out.time.allowedPeriods,out.time.periods))delete out.time.allowedPeriods;
  }
  if(domain==='phenology'){
    if(out.conditions&&out.conditions.nightOnly===out.nightOnly)delete out.conditions.nightOnly;
    if(out.months!==undefined){if(!out.seasons?.length)delete out.seasons;if(!out.excludedMonths?.length)delete out.excludedMonths;}
    if(out.conditions?.excludeWeather?.length===0)delete out.conditions.excludeWeather;
    if(out.conditions?.excludeWeatherKinds?.length===0)delete out.conditions.excludeWeatherKinds;
  }
  function prune(o){for(const [k,v] of Object.entries(o))if(v&&typeof v==='object'&&!Array.isArray(v)){prune(v);if(!Object.keys(v).length)delete o[k];}}prune(out);return out;
}
function xsmYamlFormatRule(domain,rule,geo){
  const fields=xsmYamlLexicon.fields[domain],out={};
  const enumOut=(id,value)=>value===null?({'period':'全天','schedule':'全天','weather':'不限'})[id]??null:xsmYamlLexicon.enums[id]?.write[value]??(id==='tag'?{citySquare:'城市',ruin:'遗迹'}[value]:undefined);
  const regionOut=(id,sub)=>{
    const row=(sub?geo?.subRegionById:geo?.regionById)?.[id];
    const preferred=row?.shortName||row?.name||((sub?geo?.subTerms:geo?.macroTerms)?.[id]||[])[0];
    return preferred&&xsmYamlEqual(xsmYamlSpatial(preferred,sub?'subregion':'region',geo),[id])?preferred:id;
  };
  function valueFor(s,value,parent){
    switch(s.kind){
      case 'interval':return Array.isArray(value)&&value.length===2?`${value[0]}~${value[1]}${s.unit==='celsius'?'℃':''}`:undefined;
      case 'enum':return enumOut(s.enumId,value);
      case 'enums':return value===null?enumOut(s.enumId,null):Array.isArray(value)?value.map(v=>enumOut(s.enumId,v)):undefined;
      case 'global':return value==='always'?'是':value===null?'否':undefined;
      case 'bool':return typeof value==='boolean'?(value?'是':'否'):undefined;
      case 'delta':return typeof value==='number'?(value>0?`+${value}`:String(value)):undefined;
      case 'duration':return `${value}时段`;
      case 'region':case 'subregion':return value===null||Array.isArray(value)&&!value.length?[]:Array.isArray(value)?value.map(id=>regionOut(id,s.kind==='subregion')):undefined;
      case 'regionMap':return Object.fromEntries(Object.entries(value||{}).map(([k,v])=>[regionOut(k,false),v]));
      case 'months':return value===null?'全年':value;
      case 'object':return format(value,`${parent}.${s.label}`);
      case 'objects':return Array.isArray(value)?value.map(row=>format(row,`${parent}.${s.label}`)):undefined;
      case 'triggers':return Array.isArray(value)?value.map(({type,...rest})=>format({[type]:['justCleared','darkSky'].includes(type)?true:type==='baseAndTag'?rest:rest[type]},`${parent}.${s.label}`)):undefined;
      case 'pulses':return Object.fromEntries(Object.entries(value||{}).map(([k,v])=>[enumOut('slot',k)||k,v]));
      case 'slots':return Array.isArray(value)?value.map(g=>({目标:enumOut('slot',g.slot)||g.slot,区间:g.min==null?({low:'45~65',mid:'65~88',high:'>=88'})[g.stage]:g.max==null?`>=${g.min}`:g.max===155?`[${g.min}, 155)`:`${g.min}~${g.max}`})):undefined;
      default:return value;
    }
  }
  function format(obj,parent){
    const result={};for(const s of new Set(Object.values(fields[parent]||{}))){
      if(s.status!=='active'||!s.target.length)continue;
      let v=xsmYamlGet(obj,s.target);
      if(domain==='phenology'&&parent==='环境条件'){
        if(s.label==='触发时段')continue;
        if(s.label==='出现时间'&&(obj.appearDateText||obj.appearWeekdayText||obj.appearClockText))continue;
        if(s.label==='安全度'){if(v===undefined&&obj.safetyMax===undefined)continue;v=[v??0,obj.safetyMax??100];}
        if(s.label==='前置天气'||s.label==='前置天象'){
          const groups=obj.conditions?.weatherGroups;if(!Array.isArray(groups))continue;
          const name=s.label==='前置天象',selected=groups.filter(g=>Array.isArray(g)&&g.every(k=>typeof k==='string'&&k.startsWith('name:'))===name);
          if(selected.length!==1)continue;v=name?selected[0].map(n=>n.slice(5)):selected[0];
        }
        if(s.label==='排除天气'&&obj.conditions?.excludeWeather?.length)v=[...(v||[]),...obj.conditions.excludeWeather];
      }
      if(s.kind==='flags'){
        const keys=Object.keys(xsmYamlLexicon.enums[s.enumId].write).filter(k=>k!=='any');
        if(v&&keys.some(k=>xsmYamlOwn(v,k)))result[s.label]=enumOut(s.enumId,keys.find(k=>v[k])||'any');continue;
      }
      if(s.kind==='weatherPremise'){
        const condition=obj.sky?.weatherCondition;
        if(['clear_cold','snow_or_cold'].includes(condition)){result[s.label]=enumOut('condition',condition);continue;}
        if(Array.isArray(v))result[s.label]=v.map(k=>enumOut('weather',k));else if(v===null)result[s.label]='不限';continue;
      }
      if(domain==='weather'&&s.label==='天气前提'&&(['clear_cold','snow_or_cold'].includes(v)||v==='any'&&xsmYamlOwn(obj.sky,'allowedBaseKinds')))continue;
      if(v!==undefined)result[s.label]=valueFor(s,v,parent);
    }return result;
  }
  Object.assign(out,format(rule,''));
  for(const parent of ['环境条件','生态偏好','抽选调度','环境修正']){const group=format(rule,parent);if(Object.keys(group).length)out[parent]=group;}
  if(domain==='creature'&&xsmYamlOwn(rule,'companion_pull')){
    const p=rule.companion_pull;out.伴生修正=p===null?[]:[{目标:enumOut('companion',p?.axis),偏移:p?.offset}];
  }
  if(domain==='phenology'&&Array.isArray(rule.crossTickEffects))out.跨槽余波=rule.crossTickEffects.map(p=>({目标:enumOut('aftermath',p.axis),偏移:p.offset,持续:`${p.duration}时段`}));
  return out;
}
function xsmYamlEmit(tree,padding=0,newline='\n'){
  const scalar=x=>typeof x==='number'?String(x):typeof x==='string'&&x.length&&!/[#:：,，、\[\]{}\n\r'"<>]|^[-&*!]|^\s|\s$/.test(x)?x:JSON.stringify(x??'');
  const modern=(x,i)=>x&&typeof x==='object'&&!Array.isArray(x)?`{ ${Object.entries(x).map(([k,v])=>`${scalar(k)}: ${modern(v,i+1)}`).join(', ')} }`:Array.isArray(x)?`[${x.map(v=>modern(v,i+1)).join(', ')}]`:scalar(x);
  const rows=[];
  function emit(o,b){for(const [k,v] of Object.entries(o)){
    const pad=' '.repeat(b);
    if(Array.isArray(v)&&v.some(x=>x&&typeof x==='object')){rows.push(`${pad}${k}:`);for(const x of v)rows.push(`${pad}  - ${modern(x,0)}`);}
    else if(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length){rows.push(`${pad}${k}:`);emit(v,b+2);}
    else rows.push(`${pad}${k}: ${modern(v,0)}`);
  }}emit(tree,padding);return rows.join(newline);
}
function xsmYamlStripSpans(content,spans){for(const s of [...spans].sort((a,b)=>b.start-a.start))content=content.slice(0,s.start)+content.slice(s.end);return content;}
function xsmYamlConversionError(content,message,line=1){return {content,diagnostics:[xsmYamlDiagnostic('LOSSY_FORMAT_CONVERSION',line,'规则格式',message,'保留原格式，或在源码中明确移除不能等价转换的声明。')]};}
// Reflow only the author declaration being edited. Keep untouched sections and
// mixed-format legacy spans in their original positions and bytes.
function xsmYamlEditNatural(domain,content,before,after,geo,paths){
  const split=splitEntrySections(content,domain),a=xsmYamlFormatRule(domain,before,geo),b=xsmYamlFormatRule(domain,after,geo);
  const newline=content.includes('\r\n')?'\r\n':'\n';
  const sections=Object.keys({...a,...b}).filter(k=>!xsmYamlEqual(a[k],b[k]));
  const edits=[],appended={};
  for(const key of sections){
    const locate=s=>(xsmYamlLexicon.sections[s.key]||s.key)===key||Object.values(xsmYamlLexicon.fields[domain]['']||{}).some(spec=>spec.label===key&&xsmYamlLexicon.fields[domain]['']?.[s.key]===spec);
    const matches=split.sections.filter(locate);
    if(matches.length>1)return xsmYamlConversionError(content,`规则节「${key}」分散在多处，请在原稿中直接改该项。`);
    if(!matches.length){if(xsmYamlOwn(b,key))appended[key]=b[key];continue;}
    const s=matches[0];
    if(a[key]&&b[key]&&!Array.isArray(a[key])&&!Array.isArray(b[key])&&typeof a[key]==='object'&&typeof b[key]==='object'){
      const rows=s.text.split(/(?<=\n)/), header=xsmYamlHeader.exec(rows[0]?.replace(/\r?\n$/,''));
      if(header&&!xsmYamlComment(header[3]).trim()){
        const changed=Object.keys({...a[key],...b[key]}).filter(k=>!xsmYamlEqual(a[key][k],b[key][k]));
        const childHeaders=rows.slice(1).map((r,j)=>({j:j+1,m:xsmYamlHeader.exec(r.replace(/\r?\n$/,''))})).filter(o=>o.m&&o.m[1].length>s.indent&&!o.m[2].startsWith('#'));
        const depth=childHeaders.length?Math.min(...childHeaders.map(o=>o.m[1].length)):s.indent+2, offsets=rows.map((_,j)=>rows.slice(0,j).reduce((n,row)=>n+row.length,0));
        for(const label of changed){
          const h=childHeaders.find(({m})=>m[1].length===depth&&(xsmYamlLexicon.fields[domain][key]?.[m[2]]?.label||m[2])===label);
          if(!h)continue;
          let last=h.j+1;while(last<rows.length&&/^ +\S/.test(rows[last])&&/^ */.exec(rows[last])[0].length>depth)last++;
          const line=rows[h.j].replace(/\r?\n$/,''),suffix=line.slice(xsmYamlComment(line).length);
          const retained=suffix.includes('#')?suffix:'';
          let text=xsmYamlOwn(b[key],label)?xsmYamlEmit({[label]:b[key][label]},depth,newline):'';
          if(retained&&text){const i=text.indexOf(newline);text=i<0?text+retained:text.slice(0,i)+retained+text.slice(i);}
          if(text&&rows[last-1]?.endsWith('\n'))text+=newline;
          edits.push({start:s.start+offsets[h.j],end:s.start+(offsets[last]??s.text.length),text});
        }
        const missing=changed.filter(label=>xsmYamlOwn(b[key],label)&&!childHeaders.some(({m})=>m[1].length===depth&&(xsmYamlLexicon.fields[domain][key]?.[m[2]]?.label||m[2])===label));
        if(missing.length){const text=xsmYamlEmit(Object.fromEntries(missing.map(k=>[k,b[key][k]])),depth,newline);edits.push({start:s.end,end:s.end,text:(s.text.endsWith('\n')?'':newline)+text+(s.text.endsWith('\n')?newline:'')});}
        continue;
      }
    }
    const text=xsmYamlOwn(b,key)?xsmYamlEmit({[key]:b[key]},s.indent,newline)+(s.text.endsWith('\n')?newline:''):'';
    edits.push({...s,text});
  }
  let result=content;for(const e of edits.sort((x,y)=>y.start-x.start))result=result.slice(0,e.start)+e.text+result.slice(e.end);
  if(Object.keys(appended).length){const ind=split.sections[0]?.indent??0;result+=(result&&!result.endsWith('\n')?newline:'')+xsmYamlEmit(appended,ind,newline);}
  const check=compileXsmNaturalYaml(result,domain,geo);
  if(paths.some(p=>!xsmYamlEqual(xsmYamlGet(check.patch,p.split('.')),xsmYamlGet(after,p.split('.')))))return xsmYamlConversionError(content,'改动无法在保留原格式时无损写回；未改变原稿。');
  if(check.diagnostics.filter(d=>d.severity==='warning').map(d=>`${d.code}:${d.fieldPath}`).join('|')!==compileXsmNaturalYaml(content,domain,geo).diagnostics.filter(d=>d.severity==='warning').map(d=>`${d.code}:${d.fieldPath}`).join('|'))return xsmYamlConversionError(content,'局部重排会丢弃原稿中的保留声明；请直接改原稿。');
  return {content:result,diagnostics:check.diagnostics};
}
function serializeXsmNaturalYaml(domain,form){
  const content=String(form.content??''),split=splitEntrySections(content,domain),source=compileXsmNaturalYaml(form.sourceContent??content,domain,form.effectiveGeo);
  if(source.diagnostics.some(d=>d.severity==='error'))return {content,diagnostics:source.diagnostics};
  if(source.diagnostics.some(d=>['UNIMPLEMENTED_ENGINE_CAPABILITY','UNKNOWN_GEO_NAME','LEGACY_BLOCK_OVERRIDDEN'].includes(d.code)))return xsmYamlConversionError(content,'原稿有未实现、无法解析或重叠的声明，不能在转换时丢掉。');
  if([...source.split.sections,...source.split.legacyBlocks].some(s=>s.text.split(/\r?\n/).some(line=>xsmYamlComment(line)!==line.trimEnd())))return xsmYamlConversionError(content,'原稿规则区含注释；转换会移动或丢失作者注释。');
  const rule=xsmYamlComparable(domain,form.rule||{}),tree=xsmYamlFormatRule(domain,rule,form.effectiveGeo);
  const spans=split.sections.filter(s=>xsmYamlOwn(xsmYamlLexicon.sections,s.key)||xsmYamlNewEntity.has(s.key)||xsmYamlOwn(tree,s.key)||s.key==='现象性质'&&xsmYamlOwn(tree,'现象分类')||s.key==='气象层级'&&xsmYamlOwn(tree,'天象层级')||s.key==='图标'&&xsmYamlOwn(tree,'气象图标'));
  // Flat fields compiled in mixed cards are represented by the canonical section instead.
  for(const s of split.sections)if(xsmYamlOwn(xsmYamlFlat,s.key)&&Object.values(tree).some(v=>xsmYamlOwn(v,xsmYamlFlat[s.key]))&&!spans.includes(s))spans.push(s);
  const body=xsmYamlStripSpans(content,[...spans,...split.legacyBlocks]);
  const first=body.split(/\r?\n/).filter(x=>x.trim()&&!/^\s*#/.test(x)),head=xsmYamlHeader.exec(first[0]||''),child=xsmYamlHeader.exec(first[1]||'');
  const indent=split.sections[0]?.indent??(head&&!head[3].trim()&&child&&child[1].length>head[1].length?child[1].length:0);
  const newline=content.includes('\r\n')?'\r\n':'\n',writer=xsmYamlEmit(tree,indent,newline);
  const result=writer?`${body}${body&&!body.endsWith('\n')?newline:''}${writer}`:body;
  const compiled=compileXsmNaturalYaml(result,domain,form.effectiveGeo),actual=xsmYamlComparable(domain,compiled.patch);
  // Plain identity fields that don't activate compilation remain part of the old narrative contract.
  if(!xsmYamlEqual(rule,actual)||compiled.diagnostics.some(d=>d.severity==='error'||d.code==='UNIMPLEMENTED_ENGINE_CAPABILITY'))return xsmYamlConversionError(content,'目标 YAML 不能无损表示当前显式规则。');
  return {content:result,diagnostics:compiled.diagnostics};
}

module.exports={w3CompileRules,splitEntrySections,parseSafeNaturalYaml,validateXsmIR,mergeThreeLayerRules,compileXsmNaturalYaml,stripXsmRuleSectionsForProse,serializeXsmNaturalYaml,
  xsmYamlLeafRecords,xsmYamlComparable,xsmYamlEditNatural,xsmYamlStripSpans,xsmYamlConversionError,xsmYamlEqual,xsmYamlMerge,xsmYamlGet,xsmYamlSet,xsmFailClosedAdmission};
