// Bundles src/*.js into a single self-contained TavernHelper importable script JSON.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { SCRIPT_VERSION, WORLDBOOK_VERSION, MIN_WORLDBOOK_VERSION } = require('./src/versioning');
const {
  DEFAULT_CDN_REPO,
  LEGACY_OFFICIAL_REPOS,
  PLAYER_BUNDLE_REL_PATH,
  VERSION_MANIFEST_REL_PATH,
  CDN_CFG_KEY,
  LOADER_JSDELIVR_HOSTS,
  LEGACY_SCRIPT_CARD_NAMES,
  ROOT_MIRROR_RELEASE_FILES,
  DIST_ONLY_RELEASE_FILES
} = require('./src/catalog/releaseEndpointCatalog');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

const UI_MODULES = [
  'ui/host/domUtils.js',
  'ui/host/codexPageTheme.js',
  'ui/host/docBridge.js',
  'ui/host/gestureKit.js',
  'ui/host/overlayManager.js',
  'ui/styles/baseAndCommonStyles.js',
  'ui/styles/mapHudStyles.js',
  'ui/styles/codexStyles.js',
  'ui/styles/codexPackHeroStyles.js',
  'ui/styles/masterFrequencyStyles.js',
  'ui/styles/xsmInspectorStyles.js',
  'ui/styles/textFloatStyles.js',
  'ui/styles/memoStyles.js',
  'ui/styles/uiStyles.js',
  'ui/units/codexViewportUnit.js',
  'ui/units/codexPackEmblemsUnit.js',
  'ui/units/codexPackSwitcherUnit.js',
  'ui/units/codexHeroUnit.js',
  'ui/units/splitShellUnit.js',
  'ui/units/directoryTreeUnit.js',
  'ui/units/directorySortUnit.js',
  'ui/units/ndimViewUnit.js',
  'ui/units/codexGeoSummaryUnit.js',
  'ui/units/codexActionConfirmUnit.js',
  'ui/units/filterToolbarUnit.js',
  'ui/units/codexTriggerGuideUnit.js',
  'ui/units/loreDomainCacheUnit.js',
  'ui/units/loreArticleUnit.js',
  'ui/units/tokenStatsUnit.js',
  'ui/units/masterFrequencyUnit.js',
  'ui/units/xsmInspectorUnit.js',
  'ui/registry/codexManifestPageFactory.js',
  'ui/registry/codexPageRegistry.js',
  'ui/registry/hudAppletRegistry.js',
  'ui/pages/weatherCodexAdapter.js',
  'ui/pages/phenologyCodexAdapter.js',
  'ui/units/creatureResourceUnit.js',
  'ui/pages/materialCodexPage.js',
  'ui/pages/weatherCodexPage.js',
  'ui/pages/creatureCodexPage.js',
  'ui/pages/phenologyCodexPage.js',
  'ui/units/bookTagDomUnit.js',
  'ui/units/bookShelfCardUnit.js',
  'ui/units/bookReadBannerUnit.js',
  'ui/units/bookShopToastUnit.js',
  'ui/pages/bookCodexPage.js',
  'ui/pages/masterControlDebugUnit.js',
  'ui/pages/masterControlCodexPage.js',
  'ui/pages/builtinCodexPages.js',
  'ui/map/mapPrefsBridgeUnit.js',
  'ui/map/mapSubRegionHighlight.js',
  'ui/map/mapCustomLandmarkPopover.js',
  ...(fs.existsSync(path.join(SRC, 'ui/map/mapCustomLandmarks.js')) ? ['ui/map/mapCustomLandmarks.js'] : []),
  'ui/map/mapVeilAndFx.js',
  'ui/map/mapHudLayoutEditor.js',
  'ui/map/mapChangelogModal.js',
  'ui/map/mapModulesAndSettings.js',
  'ui/map/mapHudPanels.js',
  'ui/units/textFloatTermIndexUnit.js',
  'ui/units/textFloatStreamUnit.js',
  'ui/units/textFloatDisclosureUnit.js',
  'ui/units/memoBookPresetsUnit.js',
  'ui/units/memoBookRenderUnit.js'
];

const CATALOG_MODULES = [
  'catalog/releaseEndpointCatalog.js',
  'catalog/calendarCatalog.js',
  'catalog/geoCatalog.js',
  'catalog/domainSignalCatalog.js',
  'catalog/weatherLoreCatalog.js',
  'catalog/creatureEcologyCatalog.js',
  'catalog/xsmLexiconCatalog.js',
  'catalog/authoringCatalog.js',
  'catalog/environmentTextCatalog.js',
  'catalog/worldbookTitleCatalog.js'
];

const ORDER_PLAYER = [
  ...CATALOG_MODULES,
  'poolKernel.js',
  'rulePredicates.js',
  'entryIdentity.js',
  'impactLinker.js',
  'impactBridge.js',
  'saveMigration.js',
  'memoIdentity.js',
  'storageAdapter.js',
  'calendar.js',
  'regions.js',
  'effectiveGeo.js',
  'poolAdmission.js',
  'xsmYamlCompiler.js',
  'chatMessageState.js',
  'dossierParser.js',
  'lorePack.js',
  'environmentTextConfig.js',
  'versioning.js',
  'envKernel.js',
  'domainSignals.js',
  'weatherRuleEngine.js',
  'loreScanner.js',
  'entryDiagnostics.js',
  'domainRegistry.js',
  'creatures.js',
  'creatureJournal.js',
  'phenologyRuleEngine.js',
  'phenology.js',
  'engine.js',
  'injectionRegistry.js',
  'icons.js',
  'memoStorage.js',
  'bridge.js',
  'poolCodexService.js',
  'creaturePool.js',
  'ambientFloraPool.js',
  'domainPersistence.js',
  'floraMaterialPool.js',
  'authoringRegistry.js',
  'worldPackConfig.js',
  'bookCatalog.js',
  'bookPromptBuilder.js',
  'bookPool.js',
  'virtualGreenLight.js',
  'hostResolver.js',
  'cdnUpdater.js',
  'turnAuditFormatter.js',
  'turnExtensionService.js',
  'turnEnvironmentService.js',
  'turnRuntimeActions.js',
  'regionalResourceDigest.js',
  'codexPresentationService.js',
  'publicSceneSummary.js',
  'systemInspector.js',
  'turnRuntimeOperations.js',
  'turnCoordinator.js',
  ...UI_MODULES,
  'memoBook.js',
  'textFloat.js',
  'ui.js',
  'main.js'
];

function createDevOrder(playerOrder) {
  const marker = 'ui/map/mapSubRegionHighlight.js';
  const idx = playerOrder.indexOf(marker);
  if (idx < 0) {
    throw new Error(`[build.js] ORDER_DEV cannot be constructed: required insertion marker "${marker}" is missing from ORDER_PLAYER`);
  }
  const copy = playerOrder.slice();
  copy.splice(idx + 1, 0, 'ui/map/mapDevLassoGeometry.js', 'ui/map/mapDevLassoDock.js', 'ui/map/mapDevLassoTool.js');
  return copy;
}

const ORDER_DEV = createDevOrder(ORDER_PLAYER);

function stripCommonJs(code, filename) {
  // Keep generated bundles stable regardless of the checkout's working-tree EOL.
  code = String(code).replace(/\r\n/g, '\n');
  // Remove single- or multi-line destructured require(...) lines referencing relative local modules (./ or ../)
  let out = code.replace(/^\s*const\s+\{[^{}]*\}\s*=\s*require\(['"](?:\.\.?\/)+[^'"]+['"]\);\s*\r?\n?/gm, '');
  // Remove trailing module.exports = { ... }; (including pure re-export files where require was stripped above)
  out = out.replace(/(?:^|\r?\n)\s*module\.exports\s*=\s*\{[\s\S]*?\};\s*$/m, '\n');
  const residue = [];
  if (/\brequire\s*\(/.test(out)) residue.push('require(');
  if (/\bmodule\s*\.\s*exports\b/.test(out)) residue.push('module.exports');
  if (/\bexports\s*\./.test(out)) residue.push('exports.');
  if (residue.length) {
    throw new Error(`[build.js] CommonJS residue after stripCommonJs in ${filename}: ${residue.join(', ')}`);
  }
  return `// ---- ${filename} ----\n${out.trim()}\n`;
}

function scanTopLevelDeclarations(code) {
  const names = [];
  const src = String(code || '');
  const len = src.length;
  let i = 0;
  let depth = 0;
  let parenDepth = 0;
  const tplBraceStack = [];
  let prevToken = '';
  let prevChar = '';

  const isIdentStart = ch => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
  const isIdentPart = ch => isIdentStart(ch) || (ch >= '0' && ch <= '9');
  const regexAllowedAfterKw = new Set([
    'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await', 'else', 'do'
  ]);
  const canStartRegex = () => {
    if (!prevChar) return true;
    if (regexAllowedAfterKw.has(prevToken)) return true;
    return '([{:;,=!?&|+-*%^~<>'.includes(prevChar);
  };

  while (i < len) {
    const ch = src[i];
    const next = i + 1 < len ? src[i + 1] : '';

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }

    // Multi-line comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    // Single or double quoted string
    if (ch === '\'' || ch === '"') {
      const q = ch;
      i++;
      while (i < len && src[i] !== q) {
        if (src[i] === '\\') i += 2;
        else i++;
      }
      i++;
      prevToken = '';
      prevChar = q;
      continue;
    }

    // Template literal
    if (ch === '`') {
      i++;
      while (i < len) {
        if (src[i] === '\\') {
          i += 2;
        } else if (src[i] === '`') {
          i++;
          break;
        } else if (src[i] === '$' && src[i + 1] === '{') {
          tplBraceStack.push(depth);
          depth++;
          i += 2;
          break;
        } else {
          i++;
        }
      }
      prevToken = '';
      prevChar = '`';
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex()) {
      i++;
      let inClass = false;
      while (i < len) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) {
          i++;
          while (i < len && /[a-z]/i.test(src[i])) i++;
          break;
        } else if (src[i] === '\n') {
          break;
        }
        i++;
      }
      prevToken = '';
      prevChar = '/';
      continue;
    }

    // Braces & template expression closing
    if (ch === '{') {
      depth++;
      i++;
      prevToken = '';
      prevChar = '{';
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      i++;
      if (tplBraceStack.length && tplBraceStack[tplBraceStack.length - 1] === depth) {
        tplBraceStack.pop();
        while (i < len) {
          if (src[i] === '\\') {
            i += 2;
          } else if (src[i] === '`') {
            i++;
            break;
          } else if (src[i] === '$' && src[i + 1] === '{') {
            tplBraceStack.push(depth);
            depth++;
            i += 2;
            break;
          } else {
            i++;
          }
        }
        prevToken = '';
        prevChar = '`';
      } else {
        prevToken = '';
        prevChar = '}';
      }
      continue;
    }

    if (ch === '(') {
      parenDepth++;
      i++;
      prevToken = '';
      prevChar = '(';
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      i++;
      prevToken = '';
      prevChar = ')';
      continue;
    }

    // Identifier / keyword
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(src[i])) i++;
      const word = src.slice(start, i);

      if (depth === 0 && parenDepth === 0 && prevChar !== '.' && (word === 'function' || word === 'class')) {
        let j = i;
        while (j < len && /\s/.test(src[j])) j++;
        if (word === 'function' && src[j] === '*') {
          j++;
          while (j < len && /\s/.test(src[j])) j++;
        }
        if (j < len && isIdentStart(src[j])) {
          const idStart = j;
          j++;
          while (j < len && isIdentPart(src[j])) j++;
          names.push(src.slice(idStart, j));
        }
      }

      if (depth === 0 && parenDepth === 0 && prevChar !== '.' && (word === 'const' || word === 'let' || word === 'var')) {
        let j = i;
        while (j < len && /\s/.test(src[j])) j++;
        if (j < len && isIdentStart(src[j])) {
          const idStart = j;
          j++;
          while (j < len && isIdentPart(src[j])) j++;
          names.push(src.slice(idStart, j));
        }
      }

      prevToken = word;
      prevChar = word[word.length - 1];
      continue;
    }

    prevToken = '';
    prevChar = ch;
    i++;
  }

  // The token scanner above covers ordinary top-level declarations. Add the
  // binding shapes it cannot see from the first identifier alone without ever
  // treating initializer identifiers as declarations.
  for (const match of src.matchAll(/^(?:const|let|var)\s+\{([\s\S]*?)\}\s*=/gm)) {
    for (const rawPart of match[1].split(',')) {
      const part = rawPart.trim().replace(/^\.\.\./, '');
      const alias = /^[A-Za-z_$][\w$]*\s*:\s*([A-Za-z_$][\w$]*)$/.exec(part);
      const shorthand = /^([A-Za-z_$][\w$]*)$/.exec(part);
      if (alias) names.push(alias[1]);
      else if (shorthand) names.push(shorthand[1]);
    }
  }
  for (const match of src.matchAll(/^(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=[^;\n]*;/gm)) {
    for (const extra of match[0].matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=/g)) names.push(extra[1]);
  }
  return names;
}

function compactCssChunk(chunk) {
  const raw = String(chunk || '');
  // Whitespace adjacent to a template interpolation can be semantically required
  // (for example `${scope} .child` is a descendant selector, not a compound class).
  // Preserve one boundary space while still compacting indentation inside the chunk.
  const leading = /^\s/.test(raw) ? ' ' : '';
  const trailing = /\s$/.test(raw) ? ' ' : '';
  const compact = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n');
  return leading + compact + trailing;
}

function compactBundleModule(code, relPath) {
  const src = String(code || '');
  const isStyleModule = String(relPath || '').startsWith('ui/styles/');
  const len = src.length;
  const out = [];
  let i = 0;
  let depth = 0;
  const tplBraceStack = [];
  const parenCondStack = [];
  let prevToken = '';
  let prevChar = '';
  let afterCondParen = false;

  const isIdentStart = ch => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
  const isIdentPart = ch => isIdentStart(ch) || (ch >= '0' && ch <= '9');
  const regexAllowedAfterKw = new Set([
    'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await', 'else', 'do'
  ]);
  const condParenKw = new Set(['if', 'while', 'for', 'with']);
  const canStartRegex = () => {
    if (!prevChar || afterCondParen) return true;
    if (regexAllowedAfterKw.has(prevToken)) return true;
    return '([{:;,=!?&|+-*%^~<>'.includes(prevChar);
  };

  const scanTemplateSpan = () => {
    const chunkStart = i;
    while (i < len) {
      if (src[i] === '\\') {
        i += 2;
      } else if (src[i] === '`') {
        const rawChunk = src.slice(chunkStart, i);
        out.push(isStyleModule ? compactCssChunk(rawChunk) : rawChunk, '`');
        i++;
        return 'closed';
      } else if (src[i] === '$' && src[i + 1] === '{') {
        const rawChunk = src.slice(chunkStart, i);
        out.push(isStyleModule ? compactCssChunk(rawChunk) : rawChunk, '${');
        tplBraceStack.push(depth);
        depth++;
        i += 2;
        return 'expr';
      } else {
        i++;
      }
    }
    out.push(src.slice(chunkStart, i));
    return 'eof';
  };

  while (i < len) {
    const ch = src[i];
    const next = i + 1 < len ? src[i + 1] : '';

    if (ch === '\n') {
      if (out.length && out[out.length - 1] === ' ') out.pop();
      if (out.length && out[out.length - 1] !== '\n') out.push('\n');
      i++;
      continue;
    }
    if (ch === '\r') {
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      while (i < len && (src[i] === ' ' || src[i] === '\t')) i++;
      const lastOut = out.length ? out[out.length - 1] : '\n';
      if (lastOut !== '\n' && lastOut !== ' ' && lastOut !== '${' && !',;:({[!'.includes(lastOut)) out.push(' ');
      continue;
    }

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && src[i] !== '\n') i++;
      continue;
    }

    // Multi-line comment
    if (ch === '/' && next === '*') {
      let sawNewline = false;
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') sawNewline = true;
        i++;
      }
      i += 2;
      out.push(sawNewline ? '\n' : ' ');
      continue;
    }

    // Quoted string
    if (ch === '\'' || ch === '"') {
      const q = ch;
      const start = i;
      i++;
      while (i < len && src[i] !== q) {
        if (src[i] === '\\') i += 2;
        else i++;
      }
      if (i < len) i++;
      out.push(src.slice(start, i));
      prevToken = '';
      prevChar = q;
      afterCondParen = false;
      continue;
    }

    // Template literal
    if (ch === '`') {
      out.push('`');
      i++;
      const state = scanTemplateSpan();
      prevToken = '';
      prevChar = state === 'expr' ? '{' : '`';
      afterCondParen = false;
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex()) {
      const start = i;
      i++;
      let inClass = false;
      while (i < len) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) {
          i++;
          while (i < len && /[a-z]/i.test(src[i])) i++;
          break;
        } else if (src[i] === '\n') {
          break;
        }
        i++;
      }
      out.push(src.slice(start, i));
      prevToken = '';
      prevChar = '/';
      afterCondParen = false;
      continue;
    }

    if (ch === '{') {
      if (out.length && out[out.length - 1] === ' ') out.pop();
      depth++;
      out.push('{');
      i++;
      prevToken = '';
      prevChar = '{';
      afterCondParen = false;
      continue;
    }
    if (ch === '}') {
      if (out.length && out[out.length - 1] === ' ') out.pop();
      depth = Math.max(0, depth - 1);
      out.push('}');
      i++;
      afterCondParen = false;
      if (tplBraceStack.length && tplBraceStack[tplBraceStack.length - 1] === depth) {
        tplBraceStack.pop();
        const state = scanTemplateSpan();
        prevToken = '';
        prevChar = state === 'expr' ? '{' : '`';
      } else {
        prevToken = '';
        prevChar = '}';
      }
      continue;
    }

    if (ch === '(') {
      if (out.length && out[out.length - 1] === ' ' && !isIdentPart(prevChar)) out.pop();
      parenCondStack.push(condParenKw.has(prevToken));
      out.push('(');
      i++;
      prevToken = '';
      prevChar = '(';
      afterCondParen = false;
      continue;
    }
    if (ch === ')') {
      if (out.length && out[out.length - 1] === ' ') out.pop();
      afterCondParen = Boolean(parenCondStack.pop());
      out.push(')');
      i++;
      prevToken = '';
      prevChar = ')';
      continue;
    }

    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(src[i])) i++;
      const word = src.slice(start, i);
      out.push(word);
      prevToken = word;
      prevChar = word[word.length - 1];
      afterCondParen = false;
      continue;
    }

    if (',;:]=|&?'.includes(ch) && out.length && out[out.length - 1] === ' ') out.pop();
    out.push(ch);
    prevToken = '';
    prevChar = ch;
    afterCondParen = false;
    i++;
  }

  const compacted = `// ---- ${relPath} ----\n` + out.join('').trim();
  try { new Function(compacted); }
  catch (error) { throw new Error(`[build.js] Invalid compacted module: ${relPath}`, { cause: error }); }
  return compacted;
}

function parseLocalModuleContract(code, relPath) {
  const source = String(code || '').replace(/\r\n/g, '\n');
  const imports = [];
  const requireRe = /^\s*const\s+\{([^{}]*)\}\s*=\s*require\(['"]((?:\.\.?\/)+[^'"]+)['"]\);/gm;
  let match;
  while ((match = requireRe.exec(source))) {
    const bindings = match[1].split(',').map(part => part.trim()).filter(Boolean).map(part => {
      const alias = /^([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)$/.exec(part);
      return alias ? { imported: alias[1], local: alias[2] } : { imported: part, local: part };
    });
    imports.push({ request: match[2], bindings });
  }

  const exportMatch = /module\.exports\s*=\s*\{([\s\S]*?)\};\s*$/.exec(source);
  if (!exportMatch) throw new Error(`[build.js] Missing final module.exports object in ${relPath}`);
  const exportBody = exportMatch[1].replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const exports = new Map();
  for (const rawPart of exportBody.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;
    const alias = /^([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)$/.exec(part);
    const shorthand = /^([A-Za-z_$][\w$]*)$/.exec(part);
    if (!alias && !shorthand) throw new Error(`[build.js] Unsupported export in ${relPath}: ${part}`);
    const name = (alias || shorthand)[1];
    if (exports.has(name)) throw new Error(`[build.js] Duplicate export in ${relPath}: ${name}`);
    exports.set(name, alias ? alias[2] : name);
  }
  return { imports, exports };
}

function resolveLocalRequireRelPath(fromRelPath, request) {
  const base = path.posix.dirname(String(fromRelPath).replace(/\\/g, '/'));
  let resolved = path.posix.normalize(path.posix.join(base, request));
  if (!path.posix.extname(resolved)) resolved += '.js';
  return resolved;
}

function assertImportedSymbolsExist(fileEntries) {
  const contracts = new Map();
  for (const entry of fileEntries || []) {
    if (!entry || !entry.relPath) continue;
    const rawCode = entry.rawCode == null ? entry.strippedCode : entry.rawCode;
    contracts.set(entry.relPath, {
      index: contracts.size,
      ...parseLocalModuleContract(rawCode, entry.relPath),
      declarations: new Set(scanTopLevelDeclarations(stripCommonJs(rawCode, entry.relPath)))
    });
  }
  for (const entry of fileEntries || []) {
    if (!entry || !entry.relPath) continue;
    const contract = contracts.get(entry.relPath);
    for (const imp of contract.imports) {
      const target = resolveLocalRequireRelPath(entry.relPath, imp.request);
      const targetContract = contracts.get(target);
      if (!targetContract) {
        throw new Error(`[build.js] Local import target missing from build order: ${entry.relPath} -> ${target}`);
      }
      for (const binding of imp.bindings) {
        if (!targetContract.exports.has(binding.imported)) {
          throw new Error(`[build.js] Missing imported symbol: ${entry.relPath} imports "${binding.imported}" from ${target}, which does not export "${binding.imported}"`);
        }
      }
    }
  }
  for (const [relPath, contract] of contracts) {
    for (const [exported, local] of contract.exports) {
      if (!contract.declarations.has(local) && !contract.imports.some(imp => imp.bindings.some(binding => binding.local === local))) {
        throw new Error(`[build.js] Exported symbol is not declared or imported: ${relPath} exports "${exported}"`);
      }
    }
  }
  for (const [relPath, contract] of contracts) {
    for (const { request, bindings } of contract.imports) {
      const target = resolveLocalRequireRelPath(relPath, request);
      if (contracts.get(target).index >= contract.index) {
        throw new Error(`[build.js] Forward require: ${relPath} -> ${target}`);
      }
      for (const { imported, local } of bindings) {
        if (imported !== local) {
          throw new Error(`[build.js] Aliased require in ${relPath}: ${imported} as ${local}`);
        }
      }
    }
    for (const [exported, local] of contract.exports) {
      if (exported !== local) {
        throw new Error(`[build.js] Aliased export in ${relPath}: ${exported} from ${local}`);
      }
    }
  }
}

function assertNoTopLevelCollisions(fileEntries) {
  const declared = new Map();
  for (const entry of fileEntries || []) {
    if (!entry || !entry.relPath) continue;
    const names = scanTopLevelDeclarations(entry.strippedCode);
    for (const name of names) {
      if (declared.has(name) && declared.get(name) !== entry.relPath) {
        const prevFile = declared.get(name);
        throw new Error(`[build.js] Top-level symbol collision: "${name}" declared in both ${prevFile} and ${entry.relPath}`);
      }
      declared.set(name, entry.relPath);
    }
  }
}

function buildEdition(opts) {
  const isDev = Boolean(opts && opts.isDev);
  const outputDir = (opts && (opts.outputDir || opts.outDir)) || DIST;
  const order = isDev ? ORDER_DEV : ORDER_PLAYER;
  for (const relPath of order) {
    const absolutePath = path.join(SRC, relPath);
    if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) {
      throw new Error(`[build.js] Build order references missing module: ${relPath}`);
    }
  }
  if (!order.includes('ui/map/mapCustomLandmarks.js') && /require\(['"]\.\/mapCustomLandmarks['"]\)/.test(fs.readFileSync(path.join(SRC, 'ui/map/mapVeilAndFx.js'), 'utf8'))) {
    throw new Error('mapVeilAndFx requires missing ui/map/mapCustomLandmarks.js');
  }
  const editionTag = isDev ? ' [开发版]' : '';

  const fileEntries = order.map(f => {
    const raw = fs.readFileSync(path.join(SRC, f), 'utf8');
    return { relPath: f, rawCode: raw, strippedCode: stripCommonJs(raw, f) };
  });
  assertImportedSymbolsExist(fileEntries);
  assertNoTopLevelCollisions(fileEntries);
  const parts = fileEntries.map(e => isDev ? e.strippedCode : compactBundleModule(e.strippedCode, e.relPath));
  const editionName = isDev ? 'dev' : 'player';
  const buildHash = crypto.createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 8);
  const buildToken = `${SCRIPT_VERSION}-${editionName}-${buildHash}`;

  const bundledJs = [
    `// @version v${SCRIPT_VERSION}`,
    '// @astaria-activation staged-v1',
    '// ============================================================',
    `// 阿斯塔利亚 · 世界${editionTag} (内核 v${SCRIPT_VERSION})`,
    '// 创作者 / 原世界书作者：蛋黄鸟派 & 鼠鼠剧终',
    '// 适配《命定之诗与黄昏之歌 v4.3》原版地图与《世界天象拓展》世界书',
    isDev
      ? '// 特性：开发版地图套索 · 地图天象预报 · 正文天象浮窗 · 图鉴百科与 XSM 系统 · 手账本与云端热更'
      : '// 特性：地图天象预报 · 正文天象浮窗 · 图鉴百科与 XSM 系统 · 手账本 · jsDelivr云端热更',
    '// 卸载：在酒馆助手中停用本脚本（可按需删除全局世界书「阿斯塔利亚天象同步」）',
    '// ============================================================',
    '(() => {',
    "  'use strict';",
    `  const ASTARIA_EDITION = '${editionName}';`,
    `  const ASTARIA_BUILD_TOKEN = '${buildToken}';`,
    '',
    parts.join('\n'),
    '})();'
  ].join('\n');

  // Verify syntax with Node's Function constructor
  new Function(bundledJs);

  const scriptJson = {
    type: 'script',
    enabled: true,
    name: `阿斯塔利亚 · 世界${editionTag}`,
    id: isDev ? 'a7c3f8d2-9e14-4b65-a821-7f4e90c3b211' : 'a7c3f8d2-9e14-4b65-a821-7f4e90c3b210',
    content: bundledJs,
    info: isDev
      ? '[开发版] · 作者：蛋黄鸟派 & 鼠鼠剧终 · 名称已去版本号方便云端热更，实际运行版本请在「前端模块总控」查看'
      : '作者：蛋黄鸟派 & 鼠鼠剧终 · 名称已去版本号方便云端热更，实际运行版本请在「前端模块总控」查看',
    button: {
      enabled: true,
      buttons: [
        {
          name: '阿斯塔利亚图鉴',
          visible: true
        }
      ]
    },
    data: {},
    export_with: {
      data: true,
      button: true
    }
  };

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  const outJsonPath = path.join(outputDir, `阿斯塔利亚 · 世界${editionTag}.json`);
  const outJsPath = path.join(outputDir, isDev ? 'astaria-weather.dev.bundle.js' : 'astaria-weather.bundle.js');
  fs.writeFileSync(outJsonPath, JSON.stringify(scriptJson, null, 2), 'utf8');
  fs.writeFileSync(outJsPath, bundledJs, 'utf8');

  console.log('Built:', outJsonPath, '(' + Math.round(fs.statSync(outJsonPath).size / 1024) + ' KB)');
  return { json: outJsonPath, js: outJsPath };
}

function buildCdnLoader(opts) {
  const outputDir = (opts && (opts.outputDir || opts.outDir)) || DIST;
  const defaultRepo = String((opts && opts.defaultRepo) || DEFAULT_CDN_REPO);
  const loaderJs = [
    `// @version v${SCRIPT_VERSION}`,
    '// ============================================================',
    '// 阿斯塔利亚 · 世界 [云端热更加载器]',
    '// 创作者 / 原世界书作者：蛋黄鸟派',
    `// 说明：已内置绑定仓库 ${defaultRepo}；改版本号即可从 jsDelivr 拉取新版。`,
    '// ============================================================',
    '(async () => {',
    "  'use strict';",
    `  const DEFAULT_REPO = ${JSON.stringify(defaultRepo)};`,
    `  const LEGACY_REPOS = ${JSON.stringify(LEGACY_OFFICIAL_REPOS)};`,
    `  const DEFAULT_VER = '${SCRIPT_VERSION}'; // 或在游戏内「前端模块总控」修改`,
    `  const FILE_PATH = ${JSON.stringify(PLAYER_BUNDLE_REL_PATH)};`,
    `  const CFG_KEY = ${JSON.stringify(CDN_CFG_KEY)};`,
    `  const HOSTS = ${JSON.stringify(LOADER_JSDELIVR_HOSTS)};`,
    '  const topWin = (() => { try { return window.top || window; } catch (e) { return globalThis; } })();',
    '  const st = (() => { try { return topWin.localStorage; } catch (e) { try { return localStorage; } catch (e2) { return null; } } })();',
    '  const normRepo = raw => {',
    '    const s = String(raw || "").trim().replace(/^https?:\\/\\/(?:github\\.com|raw\\.githubusercontent\\.com|(?:cdn|testingcf|fastly|gcore)\\.jsdelivr\\.net\\/gh)\\//i, "").replace(/^\\/+|\\/+$/g, "").split("@")[0].split(/[?#]/)[0];',
    '    const parts = s.split("/").filter(Boolean);',
    '    return parts.length >= 2 ? parts[0] + "/" + parts[1].replace(/\\.git$/i, "") : s;',
    '  };',
    '  const activeDefaultRepo = normRepo((topWin && topWin.__ASTARIA_DEFAULT_CDN_REPO__) || DEFAULT_REPO) || DEFAULT_REPO;',
    '  let cfg = { enabled: true, repo: activeDefaultRepo, customRepo: false, targetVersion: DEFAULT_VER, filePath: FILE_PATH };',
    '  try {',
    '    const saved = st && st.getItem(CFG_KEY);',
    '    const obj = saved ? JSON.parse(saved) : null;',
    '    if (obj && typeof obj === "object") {',
    '      const cand = obj.customRepo ? normRepo(obj.repo) : "";',
    '      const isRetiredOfficial = cand && cand.toLowerCase() !== activeDefaultRepo.toLowerCase() && LEGACY_REPOS.some(r => r.toLowerCase() === cand.toLowerCase());',
    '      cfg.repo = (cand && !isRetiredOfficial) ? cand : activeDefaultRepo;',
    '      cfg.customRepo = Boolean(cand && !isRetiredOfficial);',
    '      if (obj.targetVersion) cfg.targetVersion = String(obj.targetVersion).trim() || DEFAULT_VER;',
    '      if (obj.filePath) cfg.filePath = String(obj.filePath).replace(/^\\/+/, "") || FILE_PATH;',
    '    }',
    '  } catch (e) {}',
    '  const repo = cfg.repo || activeDefaultRepo;',
    "  const rawVer = String(cfg.targetVersion || DEFAULT_VER).trim();",
    "  const cleanVer = rawVer.replace(/^v/i, '');",
    '  const fixed = /^(\\d+)(?:\\.(\\d+))?(?:\\.(\\d+))?(\\.\\d+)?([-+][0-9A-Za-z.+-]+)?$/.exec(cleanVer);',
    '  const expected = fixed && `${+fixed[1]}.${+(fixed[2] || 0)}.${+(fixed[3] || 0)}${fixed[4] || ""}${fixed[5] || ""}`;',
    '  const mutable = /^(main|master|latest)$/i.test(rawVer);',
    '  const ref = expected ? `v${expected}` : /^latest$/i.test(rawVer) ? "main" : mutable ? rawVer.toLowerCase() : rawVer;',
    '  const basePaths = [cfg.filePath || FILE_PATH, "astaria-weather.bundle.js"];',
    `  const jsonPaths = ${JSON.stringify(LEGACY_SCRIPT_CARD_NAMES)}.flatMap(name => [`,
    '    name + ".json",',
    '  ]).map(encodeURIComponent);',
    '  const refs = mutable && ref !== "main" ? [ref, "main"] : [ref];',
    '  for (const r of refs) {',
    '    const paths = r === "main" ? basePaths.concat(jsonPaths) : basePaths;',
    '    for (const p of paths) {',
    '      for (const host of HOSTS) {',
    '        try {',
    '          const url = `https://${host}/gh/${repo}@${r}/${p}`;',
    '          const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });',
    '          if (!res.ok) continue;',
    '          let txt = await res.text();',
    '          if (txt && txt.trim().startsWith("{")) {',
    '            try { const parsed = JSON.parse(txt); if (parsed && typeof parsed.content === "string") txt = parsed.content; } catch (e) {}',
    '          }',
    '          if (!txt || txt.trimStart().startsWith("<")) continue;',
    '          const version = txt.slice(0, 2048).match(/^\\/\\/\\s*@version[ \\t]+v?(\\S+)/im)?.[1];',
    '          if (expected && version !== expected) continue;',
    '          const blob = new Blob([txt], { type: "application/javascript;charset=utf-8" });',
    '          const modUrl = URL.createObjectURL(blob);',
    '          try { await import(modUrl); } catch (impErr) { (0, eval)(txt); } finally { URL.revokeObjectURL(modUrl); }',
    '          return;',
    '        } catch (e) { /* try next mirror */ }',
    '      }',
    '    }',
    '  }',
    "  console.error('[AstariaWeather-Loader] jsDelivr 拉取失败，请检查版本 Tag 或 dist/astaria-weather.bundle.js：', repo, ref);",
    '})();'
  ].join('\n');

  new Function('return async function(){' + loaderJs + '}');

  const loaderJson = {
    type: 'script',
    enabled: false,
    name: '阿斯塔利亚 · 世界 [云端热更加载器]',
    id: 'a7c3f8d2-9e14-4b65-a821-7f4e90c3b299',
    content: loaderJs,
    info: '极简云端加载器：已永久绑定官方 GitHub 仓库，改版本号即可通过 jsDelivr 自动拉取最新脚本',
    button: { enabled: true, buttons: [] },
    data: {},
    export_with: { data: true, button: true }
  };

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  const outLoaderPath = path.join(outputDir, '阿斯塔利亚 · 世界 [云端热更加载器].json');
  fs.writeFileSync(outLoaderPath, JSON.stringify(loaderJson, null, 2), 'utf8');
  console.log('Built:', outLoaderPath, '(' + Math.round(fs.statSync(outLoaderPath).size / 1024) + ' KB)');
  return outLoaderPath;
}

function buildVersionManifest(opts) {
  const outputDir = (opts && (opts.outputDir || opts.outDir)) || DIST;
  fs.mkdirSync(outputDir, { recursive: true });
  const manifest = path.join(outputDir, VERSION_MANIFEST_REL_PATH);
  fs.writeFileSync(manifest, JSON.stringify({ scriptVersion: SCRIPT_VERSION, worldbookVersion: WORLDBOOK_VERSION,
    minWorldbookVersion: MIN_WORLDBOOK_VERSION }, null, 2) + '\n', 'utf8');
  return manifest;
}

function syncPackageVersion(packagePath = path.join(ROOT, 'package.json')) {
  const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  if (pkg.version === SCRIPT_VERSION) return false;
  const previous = pkg.version || '(missing)';
  pkg.version = SCRIPT_VERSION;
  fs.writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  console.log(`Synced package.json version: ${previous} -> ${SCRIPT_VERSION}`);
  return true;
}

function build(opts) {
  const outputDir = (opts && (opts.outputDir || opts.outDir)) || DIST;
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  if (path.resolve(outputDir) === path.resolve(DIST)) syncPackageVersion();
  const player = buildEdition({ isDev: false, outputDir });
  const dev = buildEdition({ isDev: true, outputDir });
  const loader = buildCdnLoader({ outputDir });
  const manifest = buildVersionManifest({ outputDir });
  // Only mirror the 3 player release artifacts to ROOT (AGENTS.md §1);
  // keep dev/loader artifacts strictly inside dist/ and clean stale root leftovers.
  if (path.resolve(outputDir) === path.resolve(DIST)) {
    [player.json, player.js, manifest].forEach(file => {
      fs.copyFileSync(file, path.join(ROOT, path.basename(file)));
    });
    for (const staleName of DIST_ONLY_RELEASE_FILES) {
      const staleRootPath = path.join(ROOT, staleName);
      if (fs.existsSync(staleRootPath)) fs.unlinkSync(staleRootPath);
    }
    for (const dir of [ROOT, DIST]) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile() && /^阿斯塔利亚 · 世界天象预报.*\.json$/u.test(entry.name)) {
          fs.unlinkSync(path.join(dir, entry.name));
        }
      }
    }
  }
  return { player, dev, loader, manifest, outputDir };
}

module.exports = { build, buildEdition, buildCdnLoader, buildVersionManifest, syncPackageVersion, stripCommonJs, scanTopLevelDeclarations, parseLocalModuleContract, assertImportedSymbolsExist, assertNoTopLevelCollisions, UI_MODULES, CATALOG_MODULES, ORDER_PLAYER, ORDER_DEV, ROOT_MIRROR_RELEASE_FILES, DIST_ONLY_RELEASE_FILES, createDevOrder };

if (require.main === module) build();
