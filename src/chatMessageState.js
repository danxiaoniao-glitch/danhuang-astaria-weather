// Shared role/completion gate for native and TavernHelper chat rows.
function hostIsUserMessage(row) {
  return row?.is_user === true || row?.role === 'user';
}

function hostIsCompletedChatMessage(row) {
  return Boolean(row && !row.is_system && (!row.role || row.role === 'user' || row.role === 'assistant')
    && !row.pending && !row.streaming && !row.is_streaming && !row.hidden && !row.is_hidden && !row.deleted && !row.is_deleted
    && row.complete !== false && row.extra?.complete !== false && !row.extra?.is_streaming && !row.extra?.streaming);
}

function hostIsCompletedAssistant(row) {
  return hostIsCompletedChatMessage(row) && !hostIsUserMessage(row);
}

module.exports = { hostIsUserMessage, hostIsCompletedChatMessage, hostIsCompletedAssistant };
