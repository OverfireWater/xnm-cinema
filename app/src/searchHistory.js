const HIST_KEY = "xnm.v1.searchHistory";

const limit = 10;

export function recentSearches() {
  try {
    const stored = JSON.parse(localStorage.getItem(HIST_KEY) || "[]");
    if (!Array.isArray(stored)) return [];
    const words = stored
      .filter((word) => typeof word === "string")
      .map((word) => word.trim())
      .filter(Boolean);
    return [...new Set(words)].slice(0, limit);
  } catch {
    return [];
  }
}

export function rememberSearch(value) {
  const word = value.trim();
  const previous = recentSearches();
  if (!word) return previous;
  const next = [word, ...previous.filter((item) => item !== word)].slice(
    0,
    limit,
  );
  try {
    localStorage.setItem(HIST_KEY, JSON.stringify(next));
  } catch {
    // 存储不可用时仍然允许搜索。
  }
  return next;
}

export function clearSearches() {
  localStorage.removeItem(HIST_KEY);
}
