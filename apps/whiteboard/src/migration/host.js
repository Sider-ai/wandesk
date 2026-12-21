import { board as newBoard, uid } from "../model.js";
import { createMiroMigration } from "./migration-ui.js";

const LOG = "whiteboard/migration/miro-log.json";
export const LOCAL_ONLY_WARNING =
  "Saved only on this device, so its Miro owner and members were not added.";
export function createMigrationHost({
  wandesk,
  modal,
  toast,
  download,
  addLocalBoard,
  removeLocalBoard,
  device = () => "",
}) {
  return createMiroMigration({
    modal,
    toast,
    download: (name, text, type) => download(text, name, type),
    fetch: (url, init) =>
      fetch(url, init),
    async createBoard(
      value,
      { ownerEmail, members = [] } = {},
    ) {
      const target = { ...newBoard(value.title), ...value, id: uid() };
      await addLocalBoard(target);
      // Boards on this device can only be rolled back here. They have no
      // owner or members, so the log does not read as a complete copy.
      return {
        id: `local:${device()}:${target.id}`,
        warnings: ownerEmail || members.length ? [LOCAL_ONLY_WARNING] : [],
      };
    },
    async deleteBoard(id) {
      const [kind, value] = [
        id.slice(0, id.indexOf(":")),
        id.slice(id.indexOf(":") + 1),
      ];
      if (kind !== "local") throw Error("Only local boards can be removed.");
      const [owner, board] = value.includes(":")
        ? value.split(":")
        : [null, value];
      if (owner !== null && owner !== device())
        throw Error(
          "This board was migrated to another device. Roll it back on that device.",
        );
      return removeLocalBoard(board);
    },
    async saveLog(json) {
      await wandesk().fs.write(LOG, json, {
        overwrite: true,
        createMissingParents: true,
        dedupeName: false,
      });
    },
    // No log yet is a fresh start; any other failure must not be mistaken
    // for one, or saving would replace the earlier log.
    async loadLog() {
      try {
        return await (await wandesk().fs.read(LOG)).text();
      } catch (error) {
        if (
          ["subject_does_not_exist", "ENOENT", "not_found"].includes(
            error?.code,
          )
        )
          return null;
        throw error;
      }
    },
  });
}
