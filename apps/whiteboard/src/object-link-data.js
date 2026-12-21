import { textLinkURL } from "./text-link-data.js";

const identifier = (value) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 256 &&
  !/[\u0000-\u001f\u007f]/u.test(value);
export function validObjectLink(link) {
  return (
    !!link &&
    typeof link === "object" &&
    !Array.isArray(link) &&
    Object.keys(link).length === 1 &&
    (Object.hasOwn(link, "objectId")
      ? identifier(link.objectId)
      : Object.hasOwn(link, "url") && !!textLinkURL(link.url))
  );
}
export function objectAddress(board, objectId, base) {
  if (
    (objectId !== undefined && !identifier(objectId)) ||
    !identifier(board.id)
  )
    return null;
  const url = new URL(base);
  if (!["https:", "http:"].includes(url.protocol)) return null;
  url.search = "";
  url.username = url.password = "";
  url.hash = new URLSearchParams(
    { local: board.id, ...(objectId ? { object: objectId } : {}) },
  ).toString();
  return url.href;
}
export function boardDestination(value, base) {
  try {
    const url = new URL(value, base),
      app = new URL(base);
    if (
      !textLinkURL(url.href) ||
      url.username ||
      url.password ||
      url.origin !== app.origin ||
      url.pathname !== app.pathname
    )
      return null;
    const p = new URLSearchParams(url.hash.slice(1)),
      objectId = p.get("object") || undefined;
    if (objectId !== undefined && !identifier(objectId)) return null;
    if (p.has("local") && !p.has("board") && identifier(p.get("local")))
      return { localId: p.get("local"), objectId };
  } catch {}
  return null;
}
export function linkTo(value, board, base) {
  const url = textLinkURL(value, true);
  if (!url) return null;
  const target = boardDestination(url, base);
  if (
    target?.objectId &&
    target.localId === board.id
  )
    return { objectId: target.objectId };
  return { url };
}
export function remapObjectLink(item, ids) {
  const id = item.objectLink?.objectId;
  if (ids.has(id)) item.objectLink = { objectId: ids.get(id) };
}
export function externalizeObjectLinks(items, address) {
  if (!address) return items;
  const kept = new Set(items.map((i) => i.id));
  for (const item of items) {
    const id = item.objectLink?.objectId;
    if (id && !kept.has(id)) {
      const url = address(id);
      if (url) item.objectLink = { url };
    }
  }
  return items;
}
