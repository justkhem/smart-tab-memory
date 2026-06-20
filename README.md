# Smart Tab Memory

Smart Tab Memory is a Chrome Extension Manifest V3 project that saves the current window's tabs, restores them later, and lets the user attach one short note to the saved session.

## Structure

- `manifest.json` - MV3 extension manifest
- `background.js` - service worker for session actions
- `popup.html`, `popup.css`, `popup.js` - popup interface
- `options.html`, `options.js` - options page
- `lib/storage.js` - storage helpers and defaults
- `lib/session-io.js` - import/export helpers
- `lib/categorizer.js` - local override-first keyword categorization
- `lib/pro.js` - Pro entitlement wrapper
- `assets/` - packaged extension icons

## Permissions

- `storage` - saves the session, note, and options locally in Chrome
- `tabs` - reads the current window's tab titles and URLs, then recreates saved tabs
- `tabGroups` - restores saved session groups as Chrome tab groups when supported

The extension does not request host permissions, does not inject content scripts, and does not load remote code.

## Session Data Model

Sessions are stored as an array under `smartTabMemory.sessions` in `chrome.storage.local`. Each session contains one or more groups, and each group contains a `categoryName` plus its own tabs.

```json
[
  {
    "id": "2dc8f5d8-65a4-4d48-a3b2-eef5f1c4d7d3",
    "title": "Research session",
    "createdAt": "2026-06-20T10:00:00.000Z",
    "updatedAt": "2026-06-20T10:15:00.000Z",
    "note": "Follow up on saved articles.",
    "groups": [
      {
        "id": "research",
        "categoryName": "Research",
        "suggestedName": "Research",
        "source": "suggested",
        "tabs": [
          {
            "url": "https://example.com",
            "title": "Example Domain",
            "faviconUrl": "https://example.com/favicon.ico"
          }
        ]
      }
    ]
  }
]
```

The storage helpers in `lib/storage.js` expose `createSession`, `updateSession`, `getSessions`, `deleteSession`, and `saveSessions` for save, restore, export, and future sync flows. Older flat session imports are normalized into this nested structure.

## Tiered Categorization

Smart Tab Memory uses a local, deterministic categorization pipeline. Manual category choices are stored in `smartTabMemory.userOverrides` as a domain-to-category dictionary, for example:

```json
{
  "github.com": "Coding",
  "youtube.com": "Learning"
}
```

When saving a session, each tab is categorized independently:

1. Check the base domain in `userOverrides`.
2. If an override exists, use it immediately.
3. Otherwise, score the tab title, base domain, and URL against local category keywords.
4. Group tabs by the highest-scoring category label.

## Import and Export

`lib/session-io.js` keeps session import/export logic modular for later sync integrations. The popup can export all saved sessions as JSON, Markdown, or CSV. JSON imports are validated before they are merged into local storage.

## Pro Features

`lib/pro.js` centralizes Pro entitlement checks through ExtensionPay. Save Session, Restore Session, JSON export, and JSON import stay free. Markdown export, CSV export, cloud sync, and auto-snooze are gated behind Pro.

Before publishing, replace `smart-tab-memory` in `lib/pro.js` with the ExtensionPay product id and bundle ExtensionPay's official script so `globalThis.ExtPay` is available to the background service worker.

## Keyboard Shortcut

The extension registers `Alt+Shift+S` for quick-saving the current window as a session. Users can change or disable this at `chrome://extensions/shortcuts`.

## Design System

The popup uses a restrained SaaS-style interface with one blue primary accent, neutral card surfaces, subtle borders, soft shadows, compact controls, and automatic light/dark mode support. Save and Restore are the dominant actions; import/export and Pro controls are intentionally quieter.

The icon is a minimal layered-tab mark with a small memory node. It avoids text and fine detail so it remains recognizable at 16x16 while still feeling polished at larger sizes.

## Developer Mode Testing

Use this flow for final testing before uploading to the Chrome Web Store:

1. Open Chrome and go to `chrome://extensions`.
2. Turn on Developer mode in the top-right corner.
3. Click Load unpacked.
4. Select the `Smart Tab Memory` project folder.
5. Pin Smart Tab Memory from the extensions menu.
6. Open a few normal web tabs, then click the extension icon.
7. Save the current window and confirm the session appears in the sidebar.
8. Confirm grouped categories render in the main panel.
9. Edit the sticky note and category, then confirm the updates persist after reopening the popup.
10. Restore the session into the current window or a new window.
11. Test JSON export and JSON import from More tools.

If Chrome reports an error after changes, click Reload on the extension card and reopen the popup.
