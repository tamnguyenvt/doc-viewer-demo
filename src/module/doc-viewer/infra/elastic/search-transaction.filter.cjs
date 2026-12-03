// The Elastic APM agent's transaction filter of the Doc Viewer Service, apart from the script that
// starts the agent, so a test reads it without starting one.

/** A search refused for its VIN, which bears no `vin` label, has its URL kept out of its transaction, and every other its query: what a client typed may be anything, a customer's name too (DOCVIEWER-FR-015). */
function keepTypedTextOutOfSearchTransaction(transactionPayload) {
  const requestUrl = transactionPayload.context?.request?.url;
  if (requestUrl === undefined) {
    return transactionPayload;
  }
  if (transactionPayload.context.tags?.vin === undefined) {
    delete transactionPayload.context.request.url;
    return transactionPayload;
  }
  delete requestUrl.search;
  requestUrl.raw = requestUrl.pathname;
  requestUrl.full = requestUrl.full?.split("?")[0];
  return transactionPayload;
}

module.exports = { keepTypedTextOutOfSearchTransaction };
