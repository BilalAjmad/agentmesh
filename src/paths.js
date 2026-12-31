import { join } from "node:path";
import { homedir } from "node:os";

// One canonical location for the DB and install manifest on win/mac/linux.
export const AGENTMESH_HOME = join(homedir(), ".agentmesh");

export function defaultDbPath() {
  return process.env.AGENTMESH_DB ?? dbPathForHome(homedir());
}

export function dbPathForHome(home) {
  return join(home, ".agentmesh", "memory.db");
}
