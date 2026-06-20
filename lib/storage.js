export const STORAGE_KEYS = {
  sessions: "smartTabMemory.sessions",
  options: "smartTabMemory.options",
  userOverrides: "smartTabMemory.userOverrides"
};

export const DEFAULT_OPTIONS = {
  restoreMode: "append"
};

export async function createSession({
  title = "Untitled session",
  note = "",
  groups = [],
  categories = []
} = {}) {
  const now = new Date().toISOString();
  const session = normalizeSession({
    id: crypto.randomUUID(),
    title,
    createdAt: now,
    updatedAt: now,
    note,
    groups: groups.length ? groups : categories
  });

  const sessions = await getSessions();
  await saveSessions([session, ...sessions]);
  return session;
}

export async function updateSession(id, updates = {}) {
  const sessions = await getSessions();
  const sessionIndex = sessions.findIndex((session) => session.id === id);

  if (sessionIndex === -1) {
    throw new Error("Session not found.");
  }

  const updatedSession = normalizeSession({
    ...sessions[sessionIndex],
    ...updates,
    id,
    createdAt: sessions[sessionIndex].createdAt,
    updatedAt: new Date().toISOString()
  });

  const nextSessions = [...sessions];
  nextSessions[sessionIndex] = updatedSession;
  await saveSessions(nextSessions);
  return updatedSession;
}

export async function getSessions() {
  const result = await readLocalStorage(STORAGE_KEYS.sessions);
  const sessions = Array.isArray(result[STORAGE_KEYS.sessions])
    ? result[STORAGE_KEYS.sessions]
    : [];

  return sessions.map(normalizeSession);
}

export async function deleteSession(id) {
  const sessions = await getSessions();
  const nextSessions = sessions.filter((session) => session.id !== id);
  await saveSessions(nextSessions);
  return nextSessions.length !== sessions.length;
}

export async function saveSessions(sessions) {
  if (!Array.isArray(sessions)) {
    throw new Error("Sessions must be an array.");
  }

  await writeLocalStorage({
    [STORAGE_KEYS.sessions]: sessions.map(normalizeSession)
  });
}

export async function getOptions() {
  const result = await readLocalStorage(STORAGE_KEYS.options);
  return {
    ...DEFAULT_OPTIONS,
    ...(result[STORAGE_KEYS.options] || {})
  };
}

export async function setOptions(options) {
  await writeLocalStorage({
    [STORAGE_KEYS.options]: {
      ...DEFAULT_OPTIONS,
      ...options
    }
  });
}

export async function getUserOverrides() {
  const result = await readLocalStorage(STORAGE_KEYS.userOverrides);
  const overrides = result[STORAGE_KEYS.userOverrides];

  return overrides && typeof overrides === "object" && !Array.isArray(overrides)
    ? overrides
    : {};
}

export async function saveUserOverride(domain, category) {
  const normalizedDomain = String(domain || "").trim().toLowerCase();
  const normalizedCategory = String(category || "").trim();

  if (!normalizedDomain || !normalizedCategory) {
    return getUserOverrides();
  }

  const overrides = await getUserOverrides();
  const nextOverrides = {
    ...overrides,
    [normalizedDomain]: normalizedCategory
  };

  await writeLocalStorage({
    [STORAGE_KEYS.userOverrides]: nextOverrides
  });

  return nextOverrides;
}

export async function saveUserOverrides(overrides = {}) {
  const currentOverrides = await getUserOverrides();
  const normalizedOverrides = Object.fromEntries(
    Object.entries(overrides)
      .map(([domain, category]) => [
        String(domain || "").trim().toLowerCase(),
        String(category || "").trim()
      ])
      .filter(([domain, category]) => domain && category)
  );
  const nextOverrides = {
    ...currentOverrides,
    ...normalizedOverrides
  };

  await writeLocalStorage({
    [STORAGE_KEYS.userOverrides]: nextOverrides
  });

  return nextOverrides;
}

async function readLocalStorage(keys) {
  try {
    return await chrome.storage.local.get(keys);
  } catch (error) {
    console.error("Smart Tab Memory storage read failed:", {
      keys: formatStorageKeys(keys),
      error
    });
    throw new Error("Could not read saved extension data.");
  }
}

async function writeLocalStorage(items) {
  try {
    await chrome.storage.local.set(items);
  } catch (error) {
    console.error("Smart Tab Memory storage write failed:", {
      keys: formatStorageKeys(Object.keys(items)),
      error
    });
    throw new Error("Could not save extension data.");
  }
}

function formatStorageKeys(keys) {
  return Array.isArray(keys) ? keys.join(", ") : String(keys);
}

function normalizeSession(session = {}) {
  const now = new Date().toISOString();
  const groups = normalizeGroups(session);

  return {
    id: String(session.id || crypto.randomUUID()),
    title: String(session.title || "Untitled session").trim() || "Untitled session",
    createdAt: session.createdAt || now,
    updatedAt: session.updatedAt || session.createdAt || now,
    note: String(session.note || ""),
    groups
  };
}

function normalizeGroups(session = {}) {
  if (Array.isArray(session.groups)) {
    return session.groups.map(normalizeGroup).filter((group) => group.tabs.length);
  }

  if (Array.isArray(session.categories)) {
    return session.categories.map(normalizeGroup).filter((group) => group.tabs.length);
  }

  const legacyTabs = Array.isArray(session.tabs)
    ? session.tabs.map(normalizeTab).filter((tab) => tab.url)
    : [];

  if (!legacyTabs.length) {
    return [];
  }

  const legacyName = String(session.category || "General").trim() || "General";
  return [
    {
      id: crypto.randomUUID(),
      categoryName: legacyName,
      suggestedName: legacyName,
      source: "suggested",
      tabs: legacyTabs
    }
  ];
}

function normalizeGroup(group = {}) {
  const categoryName = String(group.categoryName || group.name || group.suggestedName || "General").trim() || "General";

  return {
    id: String(group.id || crypto.randomUUID()),
    categoryName,
    suggestedName: String(group.suggestedName || categoryName).trim() || categoryName,
    source: normalizeSource(group.source),
    tabs: Array.isArray(group.tabs) ? group.tabs.map(normalizeTab).filter((tab) => tab.url) : []
  };
}

function normalizeTab(tab = {}) {
  return {
    url: String(tab.url || ""),
    title: String(tab.title || "Untitled"),
    faviconUrl: String(tab.faviconUrl || tab.favIconUrl || "")
  };
}

function normalizeSource(source) {
  return source === "manual" ? "manual" : "suggested";
}
