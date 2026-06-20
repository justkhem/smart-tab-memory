import { getUpgradeMessage, PRO_FEATURES } from "./lib/pro.js";
import { CATEGORY_OPTIONS, getBaseDomain, groupTabsByCategory } from "./lib/categorizer.js";
import { exportSessions } from "./lib/session-io.js";
import { getUserOverrides, saveUserOverrides } from "./lib/storage.js";
import { isProUser } from "./services/subscription.js";

const elements = {
  saveButton: document.querySelector("#save-session"),
  restoreButton: document.querySelector("#restore-session"),
  restoreGroupsButton: document.querySelector("#restore-groups"),
  saveDetailsButton: document.querySelector("#save-details"),
  themeToggle: document.querySelector("#theme-toggle"),
  proLearnMore: document.querySelector("#pro-learn-more"),
  exportButton: document.querySelector("#export-sessions"),
  exportFormat: document.querySelector("#export-format"),
  importButton: document.querySelector("#import-sessions"),
  importFile: document.querySelector("#import-file"),
  restoreMode: document.querySelector("#restore-mode"),
  sessionsList: document.querySelector("#sessions-list"),
  sessionCount: document.querySelector("#session-count"),
  selectedCount: document.querySelector("#selected-count"),
  newSessionNameInput: document.querySelector("#session-name"),
  selectedSessionTitleInput: document.querySelector("#selected-session-title"),
  closeTabsInput: document.querySelector("#close-tabs-after-save"),
  noteInput: document.querySelector("#session-note"),
  categorySelect: document.querySelector("#session-category"),
  categorySource: document.querySelector("#category-source"),
  categoryList: document.querySelector("#category-list"),
  status: document.querySelector("#status"),
  summary: document.querySelector("#session-summary"),
  deleteConfirm: document.querySelector("#delete-confirm"),
  confirmDeleteButton: document.querySelector("#confirm-delete"),
  cancelDeleteButton: document.querySelector("#cancel-delete")
};

const MANY_TABS_CONFIRMATION_COUNT = 10;
const THEME_STORAGE_KEY = "smartTabMemory.theme";
const USE_DEMO_DATA = false;

let savedSessions = [];
let selectedSessionId = "";
let pendingDeleteSessionId = "";
let proStatus = {
  isPro: false,
  source: "locked"
};

document.addEventListener("DOMContentLoaded", initializePopup);
elements.themeToggle.addEventListener("click", toggleTheme);
elements.saveButton.addEventListener("click", saveSession);
elements.newSessionNameInput.addEventListener("keydown", handleNewSessionNameKeydown);
elements.restoreButton.addEventListener("click", () => restoreSelectedSession({}));
elements.restoreGroupsButton.addEventListener("click", () => restoreSelectedSession({ groupByCategory: true }));
elements.saveDetailsButton.addEventListener("click", saveSessionDetails);
elements.proLearnMore.addEventListener("click", showPassiveProMessage);
elements.exportButton.addEventListener("click", exportSavedSessions);
elements.importButton.addEventListener("click", importSavedSessions);
elements.sessionsList.addEventListener("click", handleSessionListClick);
elements.categorySelect.addEventListener("change", updateSelectedCategory);
elements.confirmDeleteButton.addEventListener("click", confirmDeleteSession);
elements.cancelDeleteButton.addEventListener("click", hideDeleteConfirm);

async function initializePopup() {
  applyStoredTheme();
  renderCategoryOptions();
  await refreshSessions();
}

async function saveSession() {
  hideDeleteConfirm();
  await runAction(async () => {
    const title = getNewSessionTitle();

    if (!title) {
      setStatus("Save canceled. Add a session name when you are ready.");
      return;
    }

    const tabsToSave = await getCurrentWindowTabs();
    const userOverrides = await getUserOverrides();
    if (!tabsToSave.length) {
      throw new Error("No restorable web tabs were available to save.");
    }

    const groups = await groupTabsByCategory(tabsToSave, userOverrides);

    const result = await sendMessage({
      type: "SAVE_SESSION",
      title,
      note: "",
      groups,
      closeTabs: elements.closeTabsInput.checked
    });
    const session = result.session;
    const closeMessage = result.closedCount ? ` Closed ${result.closedCount}.` : "";
    const closeError = result.closeError ? ` ${result.closeError}` : "";

    elements.newSessionNameInput.value = "";
    setStatus(`Saved ${getSessionTabCount(session)} tab${getSessionTabCount(session) === 1 ? "" : "s"}.${closeMessage}${closeError}`, "success");
    await refreshSessions({ showBusyState: false, preferredSessionId: session.id });
  });
}

function handleNewSessionNameKeydown(event) {
  if (event.key !== "Enter") {
    return;
  }

  event.preventDefault();
  saveSession();
}

async function updateSelectedCategory() {
  hideDeleteConfirm();
  await runAction(async () => {
    const session = getSelectedSession();
    const group = getPrimaryGroup(session);
    const selectedCategory = elements.categorySelect.value;

    if (!session || !group || !selectedCategory) {
      throw new Error("Choose a saved session before changing the category.");
    }

    const overrides = buildDomainOverrides(group, selectedCategory);
    await saveUserOverrides(overrides);

    const updatedSession = await sendMessage({
      type: "UPDATE_CATEGORY",
      sessionId: session.id,
      groupId: group.id,
      name: selectedCategory,
      source: "manual"
    });

    setStatus("Category set. Smart Tab Memory will remember this choice.", "success");
    await refreshSessions({ showBusyState: false, preferredSessionId: updatedSession.id });
  });
}

async function restoreSelectedSession({ groupId = "", groupByCategory = false }) {
  hideDeleteConfirm();
  await runAction(async () => {
    const session = getSelectedSession();

    if (!session) {
      throw new Error("Choose a saved session to restore.");
    }

    const tabCount = groupId
      ? getGroupTabCount(session.groups.find((group) => group.id === groupId))
      : getSessionTabCount(session);

    if (tabCount >= MANY_TABS_CONFIRMATION_COUNT && !confirmRestore(session, tabCount, groupByCategory)) {
      setStatus("Restore canceled.");
      return;
    }

    const result = await sendMessage({
      type: "RESTORE_SESSION",
      sessionId: session.id,
      groupId,
      groupByCategory,
      restoreMode: elements.restoreMode.value
    });
    const groupMessage = result.grouped ? " Tabs were grouped." : "";
    setStatus(`Restored ${result.restoredCount} tab${result.restoredCount === 1 ? "" : "s"}.${groupMessage}`, "success");
  });
}

async function saveSessionDetails() {
  hideDeleteConfirm();
  await runAction(async () => {
    const session = getSelectedSession();

    if (!session) {
      throw new Error("Choose a saved session before editing details.");
    }

    const updatedSession = await sendMessage({
      type: "UPDATE_SESSION_DETAILS",
      sessionId: session.id,
      title: elements.selectedSessionTitleInput.value,
      note: elements.noteInput.value
    });
    setStatus("Session updated.", "success");
    await refreshSessions({ showBusyState: false, preferredSessionId: updatedSession.id });
  });
}

async function exportSavedSessions() {
  hideDeleteConfirm();
  await runAction(async () => {
    if (!savedSessions.length) {
      throw new Error("There are no sessions to export.");
    }

    if (isProExportFormat(elements.exportFormat.value) && !proStatus.isPro) {
      showUpgradePrompt(PRO_FEATURES.advancedExport);
      return;
    }

    downloadExport(exportSessions(savedSessions, elements.exportFormat.value));
    setStatus(`Exported ${savedSessions.length} session${savedSessions.length === 1 ? "" : "s"}.`, "success");
  });
}

async function importSavedSessions() {
  hideDeleteConfirm();
  await runAction(async () => {
    const file = elements.importFile.files[0];

    if (!file) {
      throw new Error("Choose a JSON file to import.");
    }

    if (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json") {
      throw new Error("Import only supports JSON files.");
    }

    const result = await sendMessage({
      type: "IMPORT_SESSIONS",
      jsonText: await file.text()
    });

    elements.importFile.value = "";
    setStatus(`Imported ${result.importedCount} session${result.importedCount === 1 ? "" : "s"}.`, "success");
    await refreshSessions({ showBusyState: false });
  });
}

async function refreshSessions({ showBusyState = false, preferredSessionId = selectedSessionId } = {}) {
  await runAction(async () => {
    if (USE_DEMO_DATA) {
      savedSessions = createDemoSessions();
      proStatus = {
        isPro: false,
        source: "demo"
      };
      selectedSessionId = getNextSelectedSessionId(preferredSessionId);
      render();
      return;
    }

    const [sessions, status] = await Promise.all([
      sendMessage({ type: "GET_SESSIONS" }),
      sendMessage({ type: "GET_PRO_STATUS" })
    ]);

    savedSessions = sessions;
    proStatus = {
      ...status,
      isPro: Boolean(status.isPro || await isProUser())
    };
    selectedSessionId = getNextSelectedSessionId(preferredSessionId);
    render();
  }, { showBusyState });
}

async function confirmDeleteSession() {
  await runAction(async () => {
    if (!pendingDeleteSessionId) {
      return;
    }

    const sessionIdToDelete = pendingDeleteSessionId;
    await sendMessage({
      type: "DELETE_SESSION",
      sessionId: sessionIdToDelete
    });

    const deletedSelectedSession = sessionIdToDelete === selectedSessionId;
    hideDeleteConfirm();
    setStatus("Session deleted.", "success");
    await refreshSessions({
      showBusyState: false,
      preferredSessionId: deletedSelectedSession ? "" : selectedSessionId
    });
  });
}

async function runAction(action, { showBusyState = true } = {}) {
  if (showBusyState) {
    setDisabled(true);
    setStatus("Working...");
  }

  try {
    await action();
  } catch (error) {
    setStatus(error.message || "Something went wrong.", "error");
  } finally {
    setDisabled(false);
  }
}

function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (!response?.ok) {
        reject(new Error(response?.error || "Request failed."));
        return;
      }

      resolve(response.payload);
    });
  });
}

function render() {
  renderSessions();
  renderSelectedSession();
  renderCategories();
  setDisabled(false);
}

function renderCategoryOptions() {
  const fragment = document.createDocumentFragment();

  CATEGORY_OPTIONS.forEach((category) => {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    fragment.append(option);
  });

  elements.categorySelect.replaceChildren(fragment);
}

function ensureCategoryOption(categoryName) {
  const normalizedCategory = String(categoryName || "").trim();

  if (!normalizedCategory || CATEGORY_OPTIONS.includes(normalizedCategory)) {
    return;
  }

  if (![...elements.categorySelect.options].some((option) => option.value === normalizedCategory)) {
    const option = document.createElement("option");
    option.value = normalizedCategory;
    option.textContent = normalizedCategory;
    elements.categorySelect.append(option);
  }
}

function renderSessions() {
  elements.sessionCount.textContent = `${savedSessions.length} session${savedSessions.length === 1 ? "" : "s"}`;
  elements.sessionsList.replaceChildren();

  if (!savedSessions.length) {
    const emptyState = document.createElement("p");
    emptyState.className = "empty-state";
    emptyState.textContent = "Save your current window to create the first session.";
    elements.sessionsList.append(emptyState);
    return;
  }

  const fragment = document.createDocumentFragment();

  savedSessions.forEach((session) => {
    const card = document.createElement("div");
    card.className = `session-card${session.id === selectedSessionId ? " active" : ""}`;
    card.dataset.sessionId = session.id;
    card.setAttribute("role", "option");
    card.setAttribute("aria-selected", String(session.id === selectedSessionId));

    const copy = document.createElement("div");
    const title = document.createElement("div");
    title.className = "session-card-title";
    title.textContent = session.title;

    const timestamp = document.createElement("div");
    timestamp.className = "session-timestamp";
    timestamp.textContent = formatDate(session.updatedAt || session.createdAt);

    const metaRow = document.createElement("div");
    metaRow.className = "session-meta-row";
    const categoryBadge = document.createElement("span");
    const primaryGroupName = getPrimaryGroup(session)?.categoryName || "General";
    categoryBadge.className = `session-category-badge category-pill ${getCategoryPillClass(primaryGroupName)}`;
    categoryBadge.textContent = getSessionGroupLabel(session);
    metaRow.append(categoryBadge);

    copy.append(title, timestamp, metaRow);

    const deleteWrap = document.createElement("span");
    deleteWrap.className = "delete-wrap";
    deleteWrap.dataset.deleteSession = session.id;

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "delete-session";
    deleteButton.dataset.deleteSession = session.id;
    deleteButton.setAttribute("aria-label", `Delete ${session.title}`);
    deleteButton.textContent = "×";
    deleteWrap.append(deleteButton);

    card.append(copy, deleteWrap);
    fragment.append(card);
  });

  elements.sessionsList.append(fragment);
}

function renderSelectedSession() {
  const session = getSelectedSession();

  if (!session) {
    elements.summary.textContent = "Save a session to start organizing tabs.";
    elements.selectedCount.textContent = "0 tabs";
    elements.selectedSessionTitleInput.value = "";
    elements.selectedSessionTitleInput.placeholder = "No session selected";
    elements.noteInput.value = "";
    elements.categorySelect.value = "General";
    updateCategorySourceLabel(null);
    return;
  }

  const primaryGroup = getPrimaryGroup(session);
  ensureCategoryOption(primaryGroup?.categoryName);
  elements.summary.textContent = `${session.groups.length} group${session.groups.length === 1 ? "" : "s"} · ${formatDate(session.updatedAt || session.createdAt)}`;
  elements.selectedCount.textContent = `${getSessionTabCount(session)} tabs`;
  elements.selectedSessionTitleInput.placeholder = "";
  elements.selectedSessionTitleInput.value = session.title || "";
  elements.noteInput.value = session.note || "";
  elements.categorySelect.value = primaryGroup?.categoryName || "General";
  updateCategorySourceLabel(primaryGroup);
}

function renderCategories() {
  const session = getSelectedSession();
  elements.categoryList.replaceChildren();

  if (!session?.groups?.length) {
    const emptyState = document.createElement("p");
    emptyState.className = "empty-state";
    emptyState.textContent = "Saved URLs will appear here by category.";
    elements.categoryList.append(emptyState);
    return;
  }

  const fragment = document.createDocumentFragment();

  session.groups.forEach((group) => {
    const details = document.createElement("details");
    details.className = "category-card";
    details.open = true;

    const summary = document.createElement("summary");
    summary.className = "category-header";

    const name = document.createElement("span");
    name.className = `category-pill ${getCategoryPillClass(group.categoryName)}`;
    name.textContent = group.categoryName;

    const count = document.createElement("span");
    count.className = "count-pill";
    count.textContent = `${group.tabs.length}`;
    summary.append(name, count);

    const urls = document.createElement("ul");
    urls.className = "url-list";
    group.tabs.forEach((tab) => {
      const item = document.createElement("li");
      item.className = "url-item";

      const title = document.createElement("div");
      title.className = "url-title";
      title.textContent = tab.title || tab.url;

      const url = document.createElement("div");
      url.className = "tab-url";
      url.textContent = tab.url;
      item.append(title, url);
      urls.append(item);
    });

    details.append(summary, urls);
    fragment.append(details);
  });

  elements.categoryList.append(fragment);
}

function setDisabled(isDisabled) {
  const hasSession = Boolean(getSelectedSession());
  elements.restoreButton.disabled = isDisabled || !hasSession;
  elements.restoreGroupsButton.disabled = isDisabled || !hasSession;
  elements.saveDetailsButton.disabled = isDisabled || !hasSession;
  elements.exportButton.disabled = isDisabled || !savedSessions.length;
  elements.exportFormat.disabled = isDisabled;
  elements.importButton.disabled = isDisabled;
  elements.importFile.disabled = isDisabled;
  elements.restoreMode.disabled = isDisabled;
  elements.selectedSessionTitleInput.disabled = isDisabled || !hasSession;
  elements.noteInput.disabled = isDisabled || !hasSession;
  elements.categorySelect.disabled = isDisabled || !hasSession;
}

function updateCategorySourceLabel(category) {
  const isManual = category?.source === "manual";
  elements.categorySource.textContent = isManual ? "Set" : "Suggested";
  elements.categorySource.classList.toggle("set", isManual);
}

function setStatus(message, type = "") {
  elements.status.textContent = message;
  elements.status.className = type ? `status ${type}` : "status";
}

function handleSessionListClick(event) {
  const deleteButton = event.target.closest("[data-delete-session]");

  if (deleteButton) {
    event.stopPropagation();
    showDeleteConfirm(deleteButton.dataset.deleteSession, deleteButton);
    return;
  }

  const card = event.target.closest("[data-session-id]");

  if (!card) {
    return;
  }

  hideDeleteConfirm();
  selectedSessionId = card.dataset.sessionId;
  render();
}

function showDeleteConfirm(sessionId, anchor) {
  pendingDeleteSessionId = sessionId;
  const rect = anchor.getBoundingClientRect();
  elements.deleteConfirm.style.left = `${Math.min(rect.left - 122, 520)}px`;
  elements.deleteConfirm.style.top = `${rect.bottom + 6}px`;
  elements.deleteConfirm.hidden = false;
}

function hideDeleteConfirm() {
  pendingDeleteSessionId = "";
  elements.deleteConfirm.hidden = true;
}

function applyStoredTheme() {
  const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  setTheme(savedTheme || (prefersDark ? "dark" : "light"));
}

function toggleTheme() {
  hideDeleteConfirm();
  const nextTheme = document.body.classList.contains("dark") ? "light" : "dark";
  setTheme(nextTheme);
  localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
}

function setTheme(theme) {
  const isDark = theme === "dark";
  document.body.classList.toggle("dark", isDark);
  document.body.classList.toggle("light", !isDark);
  elements.themeToggle.textContent = isDark ? "☼" : "◐";
  elements.themeToggle.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
}

function showUpgradePrompt(feature) {
  setStatus(`${getUpgradeMessage(feature)} Your saved sessions still work on the free plan.`, "error");
}

function showPassiveProMessage(event) {
  event.preventDefault();
  setStatus("Cloud Sync and advanced AI features are coming soon.");
}

function getSelectedSession() {
  return savedSessions.find((session) => session.id === selectedSessionId) || null;
}

function getNextSelectedSessionId(preferredSessionId) {
  if (savedSessions.some((session) => session.id === preferredSessionId)) {
    return preferredSessionId;
  }

  return savedSessions[0]?.id || "";
}

function getNewSessionTitle() {
  const enteredTitle = elements.newSessionNameInput.value.trim();

  if (enteredTitle) {
    return enteredTitle;
  }

  const promptedTitle = window.prompt("Name this new session:", "");
  return promptedTitle ? promptedTitle.trim() : "";
}

function getSessionTabCount(session) {
  return session?.groups?.reduce((total, group) => total + getGroupTabCount(group), 0) || 0;
}

function getGroupTabCount(group) {
  return group?.tabs?.length || 0;
}

function getPrimaryGroup(session) {
  return session?.groups?.[0] || null;
}

function getSessionGroupLabel(session) {
  if (!session?.groups?.length) {
    return "General";
  }

  return session.groups.length === 1
    ? session.groups[0].categoryName
    : `${session.groups.length} groups`;
}

function getCategoryPillClass(categoryName) {
  const normalizedName = String(categoryName || "General").trim().toLowerCase();
  return `pill-${normalizedName.replace(/[^a-z0-9]+/g, "-") || "general"}`;
}

function createDemoSessions() {
  const now = new Date();
  const timestamp = (minutesAgo) => new Date(now.getTime() - minutesAgo * 60 * 1000).toISOString();

  return [
    {
      id: "demo-product-launch",
      title: "Product launch workspace",
      createdAt: timestamp(180),
      updatedAt: timestamp(12),
      note: "Finalize positioning, competitor notes, and launch assets.",
      groups: [
        {
          id: "demo-coding",
          categoryName: "Coding",
          suggestedName: "Coding",
          source: "suggested",
          tabs: [
            {
              title: "Smart Tab Memory - GitHub",
              url: "https://github.com/example/smart-tab-memory",
              faviconUrl: ""
            },
            {
              title: "Chrome Extensions API Reference",
              url: "https://developer.chrome.com/docs/extensions/reference/",
              faviconUrl: ""
            }
          ]
        },
        {
          id: "demo-research",
          categoryName: "Research",
          suggestedName: "Research",
          source: "suggested",
          tabs: [
            {
              title: "Google Scholar - tab management research",
              url: "https://scholar.google.com/",
              faviconUrl: ""
            },
            {
              title: "User onboarding study",
              url: "https://example.com/research/onboarding",
              faviconUrl: ""
            }
          ]
        },
        {
          id: "demo-shopping",
          categoryName: "Shopping",
          suggestedName: "Shopping",
          source: "manual",
          tabs: [
            {
              title: "Amazon - USB-C hub comparison",
              url: "https://www.amazon.com/",
              faviconUrl: ""
            }
          ]
        }
      ]
    },
    {
      id: "demo-learning-stack",
      title: "Weekend learning stack",
      createdAt: timestamp(360),
      updatedAt: timestamp(44),
      note: "Watch the tutorial, then save the docs for implementation.",
      groups: [
        {
          id: "demo-learning",
          categoryName: "Learning",
          suggestedName: "Learning",
          source: "suggested",
          tabs: [
            {
              title: "YouTube - JavaScript patterns tutorial",
              url: "https://www.youtube.com/watch?v=demo",
              faviconUrl: ""
            },
            {
              title: "MDN Web Docs - Storage API",
              url: "https://developer.mozilla.org/",
              faviconUrl: ""
            }
          ]
        },
        {
          id: "demo-reference",
          categoryName: "Reference",
          suggestedName: "Reference",
          source: "suggested",
          tabs: [
            {
              title: "Chrome Web Store Program Policies",
              url: "https://developer.chrome.com/docs/webstore/program-policies/",
              faviconUrl: ""
            }
          ]
        }
      ]
    },
    {
      id: "demo-news-briefing",
      title: "Morning news briefing",
      createdAt: timestamp(520),
      updatedAt: timestamp(90),
      note: "Review market headlines before the team check-in.",
      groups: [
        {
          id: "demo-news",
          categoryName: "News",
          suggestedName: "News",
          source: "suggested",
          tabs: [
            {
              title: "Reuters - World news",
              url: "https://www.reuters.com/world/",
              faviconUrl: ""
            },
            {
              title: "BBC - Technology",
              url: "https://www.bbc.com/news/technology",
              faviconUrl: ""
            }
          ]
        },
        {
          id: "demo-reference-news",
          categoryName: "Reference",
          suggestedName: "Reference",
          source: "suggested",
          tabs: [
            {
              title: "Market calendar",
              url: "https://example.com/reference/market-calendar",
              faviconUrl: ""
            }
          ]
        }
      ]
    },
    {
      id: "demo-shopping-comparison",
      title: "Shopping comparison",
      createdAt: timestamp(720),
      updatedAt: timestamp(160),
      note: "Compare prices before ordering office gear.",
      groups: [
        {
          id: "demo-shopping-main",
          categoryName: "Shopping",
          suggestedName: "Shopping",
          source: "manual",
          tabs: [
            {
              title: "Amazon - monitor arm",
              url: "https://www.amazon.com/",
              faviconUrl: ""
            },
            {
              title: "Best Buy - USB-C dock",
              url: "https://www.bestbuy.com/",
              faviconUrl: ""
            },
            {
              title: "Coupon code tracker",
              url: "https://example.com/deals/coupons",
              faviconUrl: ""
            }
          ]
        }
      ]
    },
    {
      id: "demo-code-review",
      title: "Code review queue",
      createdAt: timestamp(960),
      updatedAt: timestamp(240),
      note: "Check API docs and review open issues after lunch.",
      groups: [
        {
          id: "demo-code-review-coding",
          categoryName: "Coding",
          suggestedName: "Coding",
          source: "suggested",
          tabs: [
            {
              title: "GitHub pull requests",
              url: "https://github.com/pulls",
              faviconUrl: ""
            },
            {
              title: "Stack Overflow - Chrome storage API",
              url: "https://stackoverflow.com/questions/tagged/google-chrome-extension",
              faviconUrl: ""
            }
          ]
        },
        {
          id: "demo-code-review-reference",
          categoryName: "Reference",
          suggestedName: "Reference",
          source: "suggested",
          tabs: [
            {
              title: "Chrome storage documentation",
              url: "https://developer.chrome.com/docs/extensions/reference/api/storage",
              faviconUrl: ""
            }
          ]
        }
      ]
    }
  ];
}

function buildDomainOverrides(group, categoryName) {
  const domains = new Set(
    (group?.tabs || [])
      .map((tab) => getBaseDomain(tab.url))
      .filter(Boolean)
  );

  return Object.fromEntries([...domains].map((domain) => [domain, categoryName]));
}

async function getCurrentWindowTabs() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  return tabs
    .map((tab) => ({
      id: tab.id,
      title: tab.title || "Untitled",
      url: tab.url || "",
      faviconUrl: tab.favIconUrl || ""
    }))
    .filter((tab) => isRestorableUrl(tab.url));
}

function isRestorableUrl(url) {
  try {
    return ["http:", "https:", "file:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

function confirmRestore(session, tabCount, groupByCategory) {
  const destination = groupByCategory
    ? "a new grouped window"
    : elements.restoreMode.value === "newWindow"
      ? "a new window"
      : "the current window";
  return window.confirm(`Restore "${session.title}" and open ${tabCount} tabs in ${destination}?`);
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function isProExportFormat(format) {
  return ["markdown", "csv"].includes(format);
}

function downloadExport({ content, mimeType, extension }) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `smart-tab-memory-${new Date().toISOString().slice(0, 10)}.${extension}`;
  link.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
