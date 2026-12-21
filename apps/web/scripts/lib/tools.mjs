import { execFileSync, spawnSync } from "node:child_process";

/** Stops with the name of the first missing command, so a bare "ENOENT" never reaches the user. */
export function requireTools(names) {
  for (const name of names) {
    const probe = spawnSync(name, ["--version"], { stdio: "ignore" });
    if (probe.error?.code === "ENOENT") {
      console.error(
        `The "${name}" command is missing. Install it, then run this script again.`,
      );
      process.exit(1);
    }
  }
}

export function run(command, args) {
  execFileSync(command, args, { stdio: ["ignore", "inherit", "inherit"] });
}
