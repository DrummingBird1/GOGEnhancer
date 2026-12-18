// The content script never writes price history itself: it sends `price-observed`
// to the service worker, the only writer. This stands in for the worker.
import "../../extension/lib/history-core.js";

export function installHistoryWriter() {
  const write = window.GOGPlusHistoryCore.createWriter(window.GOGPlusStorage);
  chrome.runtime.sendMessage = (msg, cb) => {
    if (msg?.type === "price-observed") write(msg).then((ok) => cb?.({ ok }));
    else cb?.();
  };
}
