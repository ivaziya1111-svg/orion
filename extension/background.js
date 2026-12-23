// Clicking the toolbar icon opens the side panel.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Alt+Y opens it too (a keyboard command counts as the user gesture sidePanel.open needs).
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-panel' && tab && tab.windowId != null) {
    chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  }
});
