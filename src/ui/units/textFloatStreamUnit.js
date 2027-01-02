'use strict';

const { bookTagStripHiddenBlocks } = require('./bookTagDomUnit');

function textFloatRowStreaming(row) {
  return Boolean(row && (row.complete === false || row.is_streaming === true || row.streaming === true
    || row.extra?.is_streaming === true || row.extra?.streaming === true));
}

function textFloatUnclosedDisclosureTag(text) {
  if (typeof text !== 'string') return false;
  const source = bookTagStripHiddenBlocks(text).replace(/&lt;/gi, '<').replace(/&gt;/gi, '>');
  for (const tag of ['world_appear', 'books_info', 'world_book_shelf', 'world_book_read']) {
    const opens = (source.match(new RegExp(`<${tag}\\b`, 'gi')) || []).length;
    const closes = (source.match(new RegExp(`<\\/${tag}\\s*>`, 'gi')) || []).length;
    if (opens > closes) return true;
  }
  return false;
}

function createTextFloatStreamReader({ TF, host, opts, onStreamSettled }) {
  function textFloatHostRoots() {
    return [host, host?.TavernHelper, host?.top, host?.top?.TavernHelper].filter(Boolean);
  }
  function textFloatElementVisible(el) {
    if (!el || el.hidden === true || el.getAttribute?.('aria-hidden') === 'true') return false;
    const style = el.style || {};
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    try {
      const win = el.ownerDocument?.defaultView || TF.doc?.defaultView;
      const computed = win?.getComputedStyle?.(el);
      if (computed && (computed.display === 'none' || computed.visibility === 'hidden')) return false;
    } catch (e) { /* mock DOM / detached node */ }
    return true;
  }
  function textFloatMesWrapStreaming(mesWrap) {
    if (!mesWrap) return false;
    const attr = mesWrap.getAttribute?.('is_streaming');
    if (attr != null && attr !== 'false') return true;
    if (mesWrap.classList?.contains?.('is_streaming')) return true;
    const stop = typeof mesWrap.querySelector === 'function' ? mesWrap.querySelector('.mes_stop, #mes_stop') : null;
    return textFloatElementVisible(stop);
  }
  function textFloatLatestChatRow() {
    for (const w of [host, host?.top].filter(Boolean)) {
      let ctx = null;
      try { ctx = typeof w.SillyTavern?.getContext === 'function' ? w.SillyTavern.getContext() : null; } catch (e) { /* ignore */ }
      for (const chat of [ctx?.chat, w.SillyTavern?.chat].filter(Array.isArray)) {
        const row = chat[chat.length - 1];
        if (row && typeof row === 'object') return { row, ctx, chat };
      }
    }
    return null;
  }
  function textFloatContextStreaming(floorId) {
    for (const w of [host, host?.top].filter(Boolean)) {
      let ctx = null;
      try { ctx = typeof w.SillyTavern?.getContext === 'function' ? w.SillyTavern.getContext() : null; } catch (e) { /* ignore */ }
      for (const chat of [ctx?.chat, w.SillyTavern?.chat].filter(Array.isArray)) {
        const row = chat[floorId];
        if (!row || typeof row !== 'object') continue;
        if (textFloatRowStreaming(row)) return true;
        if (ctx?.streamingProcessor && ctx.streamingProcessor.isFinished === false && floorId === chat.length - 1) return true;
      }
    }
    return false;
  }
  function readHostStreamingState(includeLocal = true) {
    if (includeLocal && TF.streaming.active) return { active: true, reason: TF.streaming.reason || 'host-event' };
    for (const root of textFloatHostRoots()) {
      if (root.isGenerating === true || (root.is_send_press === true && !TF.streaming.endedAt)) return { active: true, reason: 'host-flag' };
    }
    for (const w of [host, host?.top].filter(Boolean)) {
      let ctx = null;
      try { ctx = typeof w.SillyTavern?.getContext === 'function' ? w.SillyTavern.getContext() : null; } catch (e) { /* ignore */ }
      if (ctx?.streamingProcessor && ctx.streamingProcessor.isFinished === false) return { active: true, reason: 'streaming-processor' };
      if (ctx?.is_send_press === true && !TF.streaming.endedAt) return { active: true, reason: 'send-press' };
    }
    const latest = textFloatLatestChatRow();
    if (latest && textFloatRowStreaming(latest.row)) return { active: true, reason: 'chat-row' };
    const doc = TF.doc || host.document;
    const stop = doc?.querySelector?.('#mes_stop');
    if (textFloatElementVisible(stop)) return { active: true, reason: 'stop-button' };
    const mesNodes = doc?.querySelectorAll?.('.mes') || [];
    for (const mes of Array.from(mesNodes)) {
      if (textFloatMesWrapStreaming(mes)) return { active: true, reason: 'message-dom' };
    }
    return { active: false, reason: '' };
  }
  function readRawFloorMessage(floorId) {
    if (!Number.isInteger(floorId) || floorId < 0) return null;
    if (textFloatContextStreaming(floorId)) return { skip: true, streaming: true, reason: 'chat-row', text: '' };
    const range = `${floorId}-${floorId}`;
    const helperRoots = [host, host?.TavernHelper, host?.top, host?.top?.TavernHelper].filter(Boolean);
    for (const root of helperRoots) {
      if (typeof root.getChatMessages !== 'function') continue;
      try {
        const res = root.getChatMessages(range);
        const row = Array.isArray(res) ? res[0] : null;
        if (!row || typeof row !== 'object') continue;
        if (row.is_user === true || row.is_system === true || row.role === 'user' || row.role === 'system') return { skip: true, reason: 'user-message' };
        if (textFloatRowStreaming(row)) return { skip: true, streaming: true, reason: 'chat-row', text: typeof row.message === 'string' ? row.message : typeof row.mes === 'string' ? row.mes : '' };
        const txt = typeof row.message === 'string' ? row.message : typeof row.mes === 'string' ? row.mes : null;
        if (txt != null) return { text: txt };
      } catch (e) { /* try next chat source */ }
    }
    const winRoots = [host, host?.top].filter(Boolean);
    for (const w of winRoots) {
      let stCtx = null;
      try { stCtx = typeof w.SillyTavern?.getContext === 'function' ? w.SillyTavern.getContext() : null; } catch (e) { /* ignore */ }
      const chats = [stCtx?.chat, w.SillyTavern?.chat].filter(Array.isArray);
      for (const chat of chats) {
        const row = chat[floorId];
        if (!row || typeof row !== 'object') continue;
        if (row.is_user === true || row.is_system === true || row.role === 'user' || row.role === 'system') return { skip: true, reason: 'user-message' };
        const streaming = textFloatRowStreaming(row)
          || Boolean(stCtx?.streamingProcessor && stCtx.streamingProcessor.isFinished === false && floorId === chat.length - 1);
        if (streaming) return { skip: true, streaming: true, reason: 'chat-row', text: typeof row.mes === 'string' ? row.mes : typeof row.message === 'string' ? row.message : '' };
        const txt = typeof row.mes === 'string' ? row.mes : typeof row.message === 'string' ? row.message : null;
        if (txt != null) return { text: txt };
      }
    }
    return null;
  }
  function readMesTextStreaming(mesText) {
    if (TF.streaming.active) return { active: true, reason: TF.streaming.reason || 'host-event' };
    const mesWrap = typeof mesText?.closest === 'function' ? mesText.closest('.mes') : null;
    if (textFloatMesWrapStreaming(mesWrap)) return { active: true, reason: 'message-dom' };
    const idWrap = typeof mesText?.closest === 'function' ? mesText.closest('[mesid]') || mesWrap : mesWrap;
    const rawId = idWrap?.getAttribute?.('mesid');
    const floorId = rawId != null && String(rawId).trim() !== '' ? Number(rawId) : NaN;
    if (Number.isInteger(floorId) && floorId >= 0) {
      const raw = readRawFloorMessage(floorId);
      if (raw?.streaming || textFloatUnclosedDisclosureTag(raw?.text) || textFloatUnclosedDisclosureTag(mesText.textContent)) {
        return { active: true, reason: raw?.streaming ? 'chat-row' : 'unclosed-tag' };
      }
    }
    return { active: false, reason: '' };
  }
  function armStreamSettlement(reason) {
    if (TF.destroyed) return;
    if (TF.settleTimer) clearTimeout(TF.settleTimer);
    const delay = Number.isFinite(opts.streamSettleMs) ? Math.max(0, opts.streamSettleMs) : 500;
    TF.settleTimer = setTimeout(() => {
      TF.settleTimer = null;
      if (TF.destroyed) return;
      const current = readHostStreamingState(false);
      if (current.active) { markHostStreaming(true, current.reason); return; }
      TF.streaming.pending = false;
      onStreamSettled?.('stream-settled');
    }, delay);
    TF.streaming.reason = reason;
  }
  function markHostStreaming(active, reason = '') {
    if (active) {
      TF.streaming.active = true; TF.streaming.pending = true; TF.streaming.reason = reason || 'host-event'; TF.streaming.endedAt = 0;
      TF.streaming.lastActivityAt = Date.now();
      if (TF.scanTimer) { clearTimeout(TF.scanTimer); TF.scanTimer = null; }
      if (TF.settleTimer) { clearTimeout(TF.settleTimer); TF.settleTimer = null; }
      return;
    }
    const wasActive = TF.streaming.active || TF.streaming.pending;
    TF.streaming.active = false; TF.streaming.reason = reason || ''; TF.streaming.endedAt = Date.now();
    if (wasActive) armStreamSettlement(reason || 'generation-ended');
  }
  function wireHostStreamingEvents() {
    const eventRoot = typeof host.eventOn === 'function' ? host : host?.top;
    if (typeof eventRoot?.eventOn !== 'function' || !eventRoot.tavern_events) return;
    const EV = eventRoot.tavern_events; const bound = new Set();
    const subscribe = (event, callback) => {
      if (!event || bound.has(event)) return; bound.add(event);
      try {
        const returned = eventRoot.eventOn(event, callback);
        if (typeof returned === 'function') TF.eventDisposers.push(returned);
        else if (typeof eventRoot.eventOff === 'function') TF.eventDisposers.push(() => eventRoot.eventOff(event, callback));
        else if (typeof eventRoot.eventRemoveListener === 'function') TF.eventDisposers.push(() => eventRoot.eventRemoveListener(event, callback));
      } catch (e) { /* host event bridge unavailable */ }
    };
    [EV.GENERATION_STARTED, EV.STREAM_TOKEN_RECEIVED].forEach(event => subscribe(event, () => markHostStreaming(true, 'host-event')));
    [EV.GENERATION_ENDED, EV.CHARACTER_MESSAGE_RENDERED].forEach(event => subscribe(event, () => markHostStreaming(false, 'generation-ended')));
  }
  return {
    readHostStreamingState,
    readMesTextStreaming,
    readRawFloorMessage,
    markHostStreaming,
    wireHostStreamingEvents
  };
}

module.exports = {
  textFloatUnclosedDisclosureTag,
  createTextFloatStreamReader
};
