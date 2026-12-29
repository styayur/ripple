function openWorkspace() {
  return chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
}
chrome.action.onClicked.addListener(openWorkspace);
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message !== 'open-workspace') return;
  openWorkspace().then(
    () => reply(true),
    () => reply(false),
  );
  return true;
});
