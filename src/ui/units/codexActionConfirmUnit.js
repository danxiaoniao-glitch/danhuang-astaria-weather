const {
  toggleCodexCue,
  recordCodexManualEntry,
  revokeCodexManualEntries,
  openCodexConfirmDialog
} = require('../host/overlayManager');

function codexClearPagePeekSafe(pageState) {
  if (!pageState || typeof pageState !== 'object') return;
  if (pageState.peek && typeof pageState.peek === 'object') {
    pageState.peek.entryId = '';
    pageState.peek.full = false;
    pageState.peek.image = false;
    if (pageState.peek.fields && typeof pageState.peek.fields.clear === 'function') {
      pageState.peek.fields.clear();
    }
  }
  pageState.peekEntryId = '';
  pageState.peekImageEntryId = '';
  if (pageState.peekFields && typeof pageState.peekFields.clear === 'function') {
    pageState.peekFields.clear();
  }
}

function codexRunStoryCueWithConfirm(cfg = {}) {
  const {
    UI,
    opts,
    domain,
    entryId,
    cueSubkind,
    entry,
    label = '',
    isKnown = false,
    isCueActive = false,
    onBeforeConfirm,
    toggleAction,
    openConfirmDialog = openCodexConfirmDialog
  } = cfg;

  const execute = () => {
    if (typeof toggleAction === 'function') {
      return toggleAction();
    }
    try {
      return toggleCodexCue(UI, opts, domain, entryId, cueSubkind, entry);
    } catch (error) {
      if (opts && typeof opts.onWarn === 'function') opts.onWarn(error);
      return false;
    }
  };

  if (!isKnown && !isCueActive) {
    if (typeof onBeforeConfirm === 'function') onBeforeConfirm();
    openConfirmDialog(UI, {
      message: `这条${label}线索尚未收录。只排入下一轮故事正文；不会永久解锁或写入图鉴，可随时撤回。`,
      acceptLabel: '排入下轮正文',
      cancelLabel: '取消',
      onAccept: execute
    });
    return { confirmed: false, pending: true };
  }

  execute();
  return { confirmed: true, pending: false };
}

function codexRunManualRecordWithConfirm(cfg = {}) {
  const {
    UI,
    opts,
    domain,
    entryId,
    entryName,
    aliases,
    label = '',
    isManual = false,
    isNatural = false,
    revokeWhenNatural = true,
    pageState,
    onAfterAction,
    openConfirmDialog = openCodexConfirmDialog
  } = cfg;

  if (isManual && (revokeWhenNatural || !isNatural)) {
    revokeCodexManualEntries(UI, opts, domain, entryId);
    if (entryName && entryName !== entryId) {
      revokeCodexManualEntries(UI, opts, domain, entryName);
    }
    codexClearPagePeekSafe(pageState);
    if (typeof onAfterAction === 'function') onAfterAction('revoked');
    return { action: 'revoked', pending: false };
  }

  openConfirmDialog(UI, {
    message: `将该${label}条目手动标记为“已收录”？（适合旧档迁移或剧情已采集但未自动识别；不会强塞下轮正文，后续可随时撤回补录）`,
    acceptLabel: '确认补录',
    cancelLabel: '取消',
    onAccept: () => {
      codexClearPagePeekSafe(pageState);
      recordCodexManualEntry(UI, opts, domain, entryId, {
        firstAt: '手动补录',
        aliases: Array.isArray(aliases) ? aliases : [entryId]
      });
      if (typeof onAfterAction === 'function') onAfterAction('recorded');
    }
  });
  return { action: 'confirm_record', pending: true };
}

module.exports = {
  codexRunStoryCueWithConfirm,
  codexRunManualRecordWithConfirm
};
