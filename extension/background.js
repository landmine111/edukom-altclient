// Opens the standalone app page from the toolbar button.
const extApi = globalThis.browser || globalThis.chrome;
extApi.action.onClicked.addListener(() => {
  extApi.tabs.create({ url: extApi.runtime.getURL('app/index.html') });
});
