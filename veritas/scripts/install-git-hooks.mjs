/**
 * Active les hooks git du dépôt (.githooks) : mise en forme au commit,
 * contrôles du CI avant le push. Sans git (image Docker, archive), ne fait rien.
 */
import { execFileSync } from "node:child_process";

try {
  execFileSync("git", ["rev-parse", "--is-inside-work-tree"], { stdio: "ignore" });
  execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "ignore" });
} catch {
  // Pas un dépôt git : rien à installer.
}
