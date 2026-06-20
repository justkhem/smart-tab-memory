const EXPORT_SCHEMA_VERSION = 3;
const MAX_SESSIONS = 1000;
const MAX_TABS_PER_SESSION = 500;
const MAX_GROUPS_PER_SESSION = 100;
const MAX_TEXT_LENGTH = 1000;
const IMPORTABLE_PROTOCOLS = new Set(["http:", "https:", "file:"]);

export function exportSessions(sessions, format = "json") {
  switch (format) {
    case "json":
      return {
        content: JSON.stringify(createExportPayload(sessions), null, 2),
        mimeType: "application/json",
        extension: "json"
      };
    case "markdown":
      return {
        content: sessionsToMarkdown(sessions),
        mimeType: "text/markdown",
        extension: "md"
      };
    case "csv":
      return {
        content: sessionsToCsv(sessions),
        mimeType: "text/csv",
        extension: "csv"
      };
    default:
      throw new Error("Unsupported export format.");
  }
}

export function parseImportedSessions(jsonText) {
  let parsed;

  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Import file is not valid JSON.");
  }

  const sessions = Array.isArray(parsed) ? parsed : parsed?.sessions;

  if (!Array.isArray(sessions)) {
    throw new Error("Import file must contain a sessions array.");
  }

  if (sessions.length > MAX_SESSIONS) {
    throw new Error(`Import is too large. Maximum is ${MAX_SESSIONS} sessions.`);
  }

  return sessions.map(validateSession);
}

export function mergeImportedSessions(existingSessions, importedSessions) {
  const existingIds = new Set(existingSessions.map((session) => session.id));
  const now = new Date().toISOString();
  const safeImportedSessions = importedSessions.map((session) => {
    if (!existingIds.has(session.id)) {
      existingIds.add(session.id);
      return session;
    }

    const importedCopy = {
      ...session,
      id: crypto.randomUUID(),
      updatedAt: now
    };
    existingIds.add(importedCopy.id);
    return importedCopy;
  });

  return [...safeImportedSessions, ...existingSessions];
}

function createExportPayload(sessions) {
  return {
    app: "Smart Tab Memory",
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sessions
  };
}

function sessionsToMarkdown(sessions) {
  const lines = [
    "# Smart Tab Memory Export",
    "",
    `Exported: ${new Date().toISOString()}`,
    ""
  ];

  sessions.forEach((session) => {
    lines.push(`## ${escapeMarkdown(session.title)}`);
    lines.push("");
    lines.push(`- Created: ${session.createdAt}`);
    lines.push(`- Updated: ${session.updatedAt}`);
    if (session.note) {
      lines.push(`- Note: ${escapeMarkdown(session.note)}`);
    }
    lines.push("");
    session.groups.forEach((group) => {
      lines.push(`### ${escapeMarkdown(group.categoryName)}`);
      lines.push("");
      group.tabs.forEach((tab) => {
        lines.push(`- [${escapeMarkdown(tab.title)}](${tab.url})`);
      });
      lines.push("");
    });
  });

  return lines.join("\n");
}

function sessionsToCsv(sessions) {
  const rows = [
    [
      "sessionId",
      "sessionTitle",
      "sessionNote",
      "createdAt",
      "updatedAt",
      "groupId",
      "groupCategoryName",
      "groupSuggestedName",
      "groupSource",
      "tabTitle",
      "tabUrl",
      "tabFaviconUrl"
    ]
  ];

  sessions.forEach((session) => {
    session.groups.forEach((group) => {
      group.tabs.forEach((tab) => {
        rows.push([
          session.id,
          session.title,
          session.note,
          session.createdAt,
          session.updatedAt,
          group.id,
          group.categoryName,
          group.suggestedName,
          group.source,
          tab.title,
          tab.url,
          tab.faviconUrl
        ]);
      });
    });
  });

  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

function validateSession(session) {
  if (!session || typeof session !== "object") {
    throw new Error("Each imported session must be an object.");
  }

  const groups = getImportedGroups(session);

  const now = new Date().toISOString();

  return {
    id: validText(session.id) || crypto.randomUUID(),
    title: validText(session.title) || "Imported session",
    createdAt: validDate(session.createdAt) || now,
    updatedAt: validDate(session.updatedAt) || validDate(session.createdAt) || now,
    note: validText(session.note),
    groups
  };
}

function getImportedGroups(session) {
  if (Array.isArray(session.groups)) {
    if (session.groups.length > MAX_GROUPS_PER_SESSION) {
      throw new Error(`A session has too many groups. Maximum is ${MAX_GROUPS_PER_SESSION}.`);
    }

    return session.groups.map(validateGroup).filter((group) => group.tabs.length);
  }

  if (Array.isArray(session.categories)) {
    if (session.categories.length > MAX_GROUPS_PER_SESSION) {
      throw new Error(`A session has too many groups. Maximum is ${MAX_GROUPS_PER_SESSION}.`);
    }

    return session.categories.map(validateGroup).filter((group) => group.tabs.length);
  }

  if (!Array.isArray(session.tabs)) {
    throw new Error("Each imported session must include a groups array.");
  }

  const legacyName = validText(session.category) || "General";
  return [
    validateGroup({
      id: crypto.randomUUID(),
      categoryName: legacyName,
      suggestedName: legacyName,
      tabs: session.tabs
    })
  ];
}

function validateGroup(group) {
  if (!group || typeof group !== "object") {
    throw new Error("Each imported group must be an object.");
  }

  if (!Array.isArray(group.tabs)) {
    throw new Error("Each imported group must include a tabs array.");
  }

  if (group.tabs.length > MAX_TABS_PER_SESSION) {
    throw new Error(`A group has too many tabs. Maximum is ${MAX_TABS_PER_SESSION}.`);
  }

  const categoryName = validText(group.categoryName) || validText(group.name) || validText(group.suggestedName) || "General";

  return {
    id: validText(group.id) || crypto.randomUUID(),
    categoryName,
    suggestedName: validText(group.suggestedName) || categoryName,
    source: normalizeSource(group.source),
    tabs: group.tabs.map(validateTab).filter(Boolean)
  };
}

function validateTab(tab) {
  if (!tab || typeof tab !== "object") {
    throw new Error("Each imported tab must be an object.");
  }

  const url = validText(tab.url);

  if (!isValidUrl(url)) {
    throw new Error("Imported tabs must include valid URLs.");
  }

  return {
    url,
    title: validText(tab.title) || url,
    faviconUrl: validText(tab.faviconUrl || tab.favIconUrl)
  };
}

function validText(value) {
  if (typeof value !== "string") {
    return "";
  }

  return value.trim().slice(0, MAX_TEXT_LENGTH);
}

function validDate(value) {
  if (typeof value !== "string") {
    return "";
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString();
}

function isValidUrl(value) {
  try {
    const url = new URL(value);
    return IMPORTABLE_PROTOCOLS.has(url.protocol) && Boolean(url.href);
  } catch {
    return false;
  }
}

function normalizeSource(source) {
  return source === "manual" ? "manual" : "suggested";
}

function csvCell(value) {
  return `"${String(value || "").replaceAll('"', '""')}"`;
}

function escapeMarkdown(value) {
  return String(value || "").replace(/[\\[\]()_*`#]/g, "\\$&");
}
