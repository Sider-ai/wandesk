import { fail } from "@wandesk/shared/http.ts";
export const directory = {
  owner: "contacts",
  consumers: new Set(["calendar"]),
  read(sql: SqlStorage, cursor?: string) {
    const after = Number(cursor ?? 0);
    if (!Number.isSafeInteger(after) || after < 0)
      fail(400, "无效的通讯录游标");
    if (
      !sql
        .exec(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='contacts'",
        )
        .toArray().length
    )
      return { contacts: [], cursor: null };
    const rows = sql
      .exec(
        `SELECT c.id AS seq,c.recordId AS id,c.firstName,c.lastName,c.nickname,c.company,c.favorite,
          (SELECT json_group_array(json_object('label',e.label,'value',e.value))
           FROM emails e WHERE e.scopeKey=c.scopeKey AND e.parentKey=c.rowKey) AS emails
         FROM contacts c WHERE c.id>? ORDER BY c.id LIMIT 201`,
        after,
      )
      .toArray();
    return {
      contacts: rows.slice(0, 200).map((c) => ({
        id: c.id,
        name:
          [c.firstName, c.lastName].filter(Boolean).join(" ") ||
          c.nickname ||
          c.company,
        company: c.company,
        favorite: !!c.favorite,
        emails: JSON.parse(String(c.emails)),
      })),
      cursor: rows.length > 200 ? String(rows[199].seq) : null,
    };
  },
};
