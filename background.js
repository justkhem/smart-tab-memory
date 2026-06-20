import {
  createSession,
  getOptions,
  getUserOverrides,
  getSessions,
  deleteSession,
  saveSessions,
  updateSession
} from "./lib/storage.js";
import { groupTabsByCategory } from "./lib/categorizer.js";
import { mergeImportedSessions, parseImportedSessions } from "./lib/session-io.js";
import { getProStatus, openUpgradePage } from "./lib/pro.js";

const RESTORABLE_PROTOCOLS = new Set(["http:", "https:", "file:"]);

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === chrome.runtime.OnInstalledReason.INSTALL) {
    initializeDefaultOptions();
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "save-current-window") {
    return;
  }

  saveCurrentSession().catch((error) => {
    console.error("Smart Tab Memory command failed:", error);
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((payload) => sendResponse({ ok: true, payload }))
    .catch((error) => {
      console.error("Smart Tab Memory error:", error);
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : "Unknown error"
      });
    });

  return true;
});

async function handleMessage(message) {
  switch (message?.type) {
    case "SAVE_SESSION":
      return saveCurrentSession({
        title: message.title,
        note: message.note,
        groups: message.groups,
        categories: message.categories,
        closeTabs: message.closeTabs
      });
    case "RESTORE_SESSION":
      return restoreSavedSession({
        sessionId: message.sessionId,
        groupId: message.groupId || message.categoryId,
        groupByCategory: message.groupByCategory,
        restoreMode: message.restoreMode
      });
    case "UPDATE_SESSION_DETAILS":
      return updateSessionDetails({
        sessionId: message.sessionId,
        title: message.title,
        note: message.note
      });
    case "UPDATE_CATEGORY":
      return updateCategory({
        sessionId: message.sessionId,
        groupId: message.groupId || message.categoryId,
        name: message.name,
        source: message.source
      });
    case "DELETE_SESSION":
      return removeSession(message.sessionId);
    case "GET_SESSIONS":
      return getSessions();
    case "IMPORT_SESSIONS":
      return importSessions(message.jsonText);
    case "GET_PRO_STATUS":
      return getProStatus();
    case "OPEN_UPGRADE_PAGE":
      return openUpgradePage();
    default:
      throw new Error("Unsupported request.");
  }
}

async function initializeDefaultOptions() {
  try {
    await chrome.storage.local.set({
      "smartTabMemory.options": {
        restoreMode: "append"
      }
    });
    console.info("Smart Tab Memory default options initialized.");
  } catch (error) {
    console.error("Smart Tab Memory install setup failed while writing default options:", error);
  }
}

async function saveCurrentSession({ title, note = "", groups = [], categories = [], closeTabs = false } = {}) {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const tabsToSave = tabs
    .map(toSavedTab)
    .filter((tab) => isRestorableUrl(tab.url));

  if (!tabsToSave.length) {
    throw new Error("No restorable web tabs were available to save.");
  }

  const session = await createSession({
    title: String(title || "").trim() || createDefaultSessionTitle(tabsToSave),
    note,
    groups: Array.isArray(groups) && groups.length
      ? groups
      : categories,
    categories: Array.isArray(categories) && categories.length
      ? categories
      : await groupTabsByCategory(tabsToSave, await getUserOverrides())
  });

  const closeResult = closeTabs ? await tryCloseSavedTabs(tabsToSave) : { closedCount: 0 };
  return { session, ...closeResult };
}

async function restoreSavedSession({ sessionId, groupId, groupByCategory = false, restoreMode } = {}) {
  const [sessions, options] = await Promise.all([getSessions(), getOptions()]);
  const session = sessions.find((savedSession) => savedSession.id === sessionId) || sessions[0];
  const selectedRestoreMode = restoreMode || options.restoreMode;
  const groups = getSessionGroups(session);

  if (!groups.length) {
    throw new Error("No saved session found.");
  }

  const groupsToRestore = groupId
    ? groups.filter((group) => group.id === groupId)
    : groups;
  const restorableGroups = groupsToRestore
    .map((group) => ({
      ...group,
      tabs: group.tabs.filter((tab) => isRestorableUrl(tab.url))
    }))
    .filter((group) => group.tabs.length);
  const restorableTabs = restorableGroups.flatMap((group) => group.tabs);

  if (!restorableTabs.length) {
    throw new Error("Saved session has no restorable web pages.");
  }

  if (groupByCategory && !groupId) {
    return restoreCategoriesAsGroups(restorableGroups);
  }

  if (selectedRestoreMode === "newWindow") {
    const [firstTab, ...remainingTabs] = restorableTabs;
    const window = await chrome.windows.create({ url: firstTab.url, focused: true });
    await Promise.all(
      remainingTabs.map((tab) =>
        chrome.tabs.create({ windowId: window.id, url: tab.url, active: false })
      )
    );
    return { restoredCount: restorableTabs.length, sessionId: session.id };
  }

  await Promise.all(restorableTabs.map((tab) => chrome.tabs.create({ url: tab.url, active: false })));
  return { restoredCount: restorableTabs.length, sessionId: session.id };
}

async function updateSessionDetails({ sessionId, title, note } = {}) {
  const trimmedNote = String(note || "").trim();
  const sessions = await getSessions();
  const session = sessions.find((savedSession) => savedSession.id === sessionId) || sessions[0];

  if (!session) {
    throw new Error("Save a session before adding a note.");
  }

  return updateSession(session.id, {
    title: String(title || session.title || "Untitled session").trim(),
    note: trimmedNote
  });
}

async function updateCategory({ sessionId, groupId, name, source = "manual" } = {}) {
  const sessions = await getSessions();
  const session = sessions.find((savedSession) => savedSession.id === sessionId);

  if (!session) {
    throw new Error("Session not found.");
  }

  const groups = getSessionGroups(session).map((group) =>
    group.id === groupId
      ? {
          ...group,
          categoryName: String(name || group.categoryName).trim() || group.suggestedName,
          source: source === "manual" ? "manual" : "suggested"
        }
      : group
  );

  return updateSession(session.id, { groups });
}

async function importSessions(jsonText) {
  const importedSessions = parseImportedSessions(String(jsonText || ""));

  if (!importedSessions.length) {
    throw new Error("Import file did not include any sessions.");
  }

  const existingSessions = await getSessions();
  const nextSessions = mergeImportedSessions(existingSessions, importedSessions);
  await saveSessions(nextSessions);

  return {
    importedCount: importedSessions.length,
    totalCount: nextSessions.length
  };
}

async function removeSession(sessionId) {
  const deleted = await deleteSession(sessionId);

  if (!deleted) {
    throw new Error("Session not found.");
  }

  return { deleted: true };
}

function toSavedTab(tab) {
  return {
    id: tab.id,
    title: tab.title || "Untitled",
    url: tab.url || "",
    faviconUrl: tab.favIconUrl || ""
  };
}

async function restoreCategoriesAsGroups(groups) {
  const window = await chrome.windows.create({
    url: groups[0].tabs[0].url,
    focused: true
  });
  const initialTabs = await chrome.tabs.query({ windowId: window.id });
  const firstTabId = initialTabs[0]?.id;
  const createdTabIdsByGroup = new Map([[groups[0].id, [firstTabId].filter(Number.isInteger)]]);

  for (const [groupIndex, group] of groups.entries()) {
    const tabsToCreate = groupIndex === 0 ? group.tabs.slice(1) : group.tabs;
    const createdTabs = await Promise.all(
      tabsToCreate.map((tab) =>
        chrome.tabs.create({ windowId: window.id, url: tab.url, active: false })
      )
    );
    createdTabIdsByGroup.set(group.id, [
      ...(createdTabIdsByGroup.get(group.id) || []),
      ...createdTabs.map((tab) => tab.id).filter(Number.isInteger)
    ]);
  }

  const grouped = await tryGroupTabs(createdTabIdsByGroup, groups);

  return {
    restoredCount: groups.flatMap((group) => group.tabs).length,
    grouped
  };
}

async function tryGroupTabs(createdTabIdsByGroup, groups) {
  if (!chrome.tabs.group || !chrome.tabGroups?.update) {
    return false;
  }

  try {
    for (const group of groups) {
      const tabIds = createdTabIdsByGroup.get(group.id) || [];

      if (tabIds.length) {
        const chromeGroupId = await chrome.tabs.group({ tabIds });
        await chrome.tabGroups.update(chromeGroupId, {
          title: group.categoryName,
          collapsed: false
        });
      }
    }
    return true;
  } catch (error) {
    console.warn("Smart Tab Memory could not group restored tabs:", error);
    return false;
  }
}

async function closeSavedTabs(tabs) {
  const tabIds = tabs.map((tab) => tab.id).filter(Number.isInteger);

  if (!tabIds.length) {
    return 0;
  }

  await chrome.tabs.remove(tabIds);
  return tabIds.length;
}

async function tryCloseSavedTabs(tabs) {
  try {
    return {
      closedCount: await closeSavedTabs(tabs)
    };
  } catch {
    return {
      closedCount: 0,
      closeError: "Tabs were saved, but Chrome could not close them."
    };
  }
}

function createDefaultSessionTitle(tabs) {
  const date = new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date());

  return tabs.length ? `${tabs.length} tabs - ${date}` : `Empty session - ${date}`;
}

function getSessionGroups(session) {
  return Array.isArray(session?.groups) ? session.groups : [];
}

function isRestorableUrl(url) {
  try {
    return RESTORABLE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}
