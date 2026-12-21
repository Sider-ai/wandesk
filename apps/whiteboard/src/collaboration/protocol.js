export const ASSET = /^asset:([a-f0-9]{64})$/;
// Board roles, from most to least capable. Commenters can discuss, react,
// and vote but not change content; viewers only read and follow.
export const ROLES = ["owner", "facilitator", "editor", "commenter", "viewer"];
export const canEditContent = (role) =>
  role === "owner" || role === "facilitator" || role === "editor";
export const canComment = (role) =>
  canEditContent(role) || role === "commenter";
export const canManage = (role) => role === "owner" || role === "facilitator";
