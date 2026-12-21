import { escape } from "../model.js";
// Board data can be written by any participant, so a Jira link is shown
// only for an issue page on a Jira Cloud site; anything else shows the key
// alone.
export function jiraLink(jira) {
  const key = escape(jira.key);
  try {
    const url = new URL(jira.url);
    if (
      url.protocol === "https:" &&
      /^[a-z0-9-]+\.atlassian\.net$/.test(url.hostname) &&
      !url.port &&
      url.pathname === `/browse/${jira.key}` &&
      !url.search &&
      !url.hash
    )
      return `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer">${key}</a>`;
  } catch {}
  return `<span data-user-content>${key}</span>`;
}
