export const CATEGORY_OPTIONS = [
  "Coding",
  "Learning",
  "Shopping",
  "News",
  "Research",
  "Reference",
  "General"
];

export const categoryRules = {
  Coding: [
    "api",
    "bug",
    "code",
    "developer",
    "github",
    "gitlab",
    "programming",
    "repository",
    "sdk",
    "stack overflow",
    "stackoverflow"
  ],
  Learning: [
    "course",
    "edx",
    "khan academy",
    "lecture",
    "lesson",
    "tutorial",
    "training",
    "video",
    "youtube"
  ],
  Shopping: [
    "amazon",
    "cart",
    "checkout",
    "coupon",
    "deal",
    "ebay",
    "etsy",
    "order",
    "price",
    "product",
    "shopping"
  ],
  News: [
    "bbc",
    "breaking",
    "cnn",
    "daily",
    "headline",
    "news",
    "nytimes",
    "politics",
    "reuters",
    "the guardian",
    "washington post",
    "world"
  ],
  Research: [
    "abstract",
    "arxiv",
    "citation",
    "google scholar",
    "journal",
    "paper",
    "pubmed",
    "research",
    "scholar",
    "study"
  ],
  Reference: [
    "documentation",
    "docs",
    "guide",
    "manual",
    "mdn",
    "reference",
    "readthedocs",
    "support",
    "wiki",
    "wikipedia"
  ],
  General: []
};

export function getSmartCategory(tab = {}, userOverrides = {}) {
  const domain = getBaseDomain(tab.url);

  if (domain && userOverrides[domain]) {
    return {
      category: normalizeCategoryName(userOverrides[domain]),
      source: "manual",
      matchedDomain: domain,
      score: Number.MAX_SAFE_INTEGER
    };
  }

  const scores = scoreTab(tab);
  const [category, score] = Object.entries(scores)
    .filter(([name]) => name !== "General")
    .sort((first, second) => second[1] - first[1])[0] || ["General", 0];

  return {
    category: score > 0 ? category : "General",
    source: "suggested",
    matchedDomain: "",
    score
  };
}

export function categorizeTab(tab = {}, userOverrides = {}) {
  return getSmartCategory(tab, userOverrides);
}

export function categorizeTabs(tabs = [], userOverrides = {}) {
  const results = tabs.map((tab) => getSmartCategory(tab, userOverrides));
  const categoryScores = new Map();

  results.forEach((result) => {
    const currentScore = categoryScores.get(result.category) || 0;
    categoryScores.set(result.category, currentScore + Math.max(result.score, 1));
  });

  const [category = "General", score = 0] = [...categoryScores.entries()]
    .sort((first, second) => second[1] - first[1])[0] || [];

  return {
    category,
    source: results.some((result) => result.source === "manual") ? "manual" : "suggested",
    matchedDomain: results.find((result) => result.matchedDomain)?.matchedDomain || "",
    score
  };
}

export function groupTabsByCategory(tabs = [], userOverrides = {}) {
  const groupsByCategory = new Map();

  tabs.forEach((tab) => {
    const result = getSmartCategory(tab, userOverrides);
    const categoryName = result.category;

    if (!groupsByCategory.has(categoryName)) {
      groupsByCategory.set(categoryName, {
        id: crypto.randomUUID(),
        categoryName,
        suggestedName: categoryName,
        source: result.source,
        tabs: []
      });
    }

    const group = groupsByCategory.get(categoryName);
    group.source = group.source === "manual" || result.source === "manual" ? "manual" : "suggested";
    group.tabs.push({
      url: tab.url,
      title: tab.title || "Untitled",
      faviconUrl: tab.faviconUrl || ""
    });
  });

  return [...groupsByCategory.values()];
}

export function getBaseDomain(url) {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
    const parts = hostname.split(".");

    if (parts.length <= 2) {
      return hostname;
    }

    return parts.slice(-2).join(".");
  } catch {
    return "";
  }
}

function scoreTab(tab = {}) {
  const metadata = `${getBaseDomain(tab.url)} ${tab.url || ""} ${tab.title || ""}`.toLowerCase();
  const scores = createEmptyScores();

  Object.entries(categoryRules).forEach(([category, keywords]) => {
    keywords.forEach((keyword) => {
      if (metadata.includes(keyword.toLowerCase())) {
        scores[category] += 1;
      }
    });
  });

  return scores;
}

function createEmptyScores() {
  return Object.fromEntries(CATEGORY_OPTIONS.map((category) => [category, 0]));
}

function normalizeCategoryName(categoryName) {
  const normalizedCategory = String(categoryName || "").trim();
  const knownCategory = CATEGORY_OPTIONS.find(
    (category) => category.toLowerCase() === normalizedCategory.toLowerCase()
  );

  return knownCategory || "General";
}
