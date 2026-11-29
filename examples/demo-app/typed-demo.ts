// Example showing how `flaglens types` gives compile-time TypeScript safety
import { createTypedFlags, type FlagsmithFlagsLike } from "./flaglens.generated.js";

export function evaluateDemoFlags(rawFlags: FlagsmithFlagsLike) {
  const flags = createTypedFlags(rawFlags);

  // Full IDE autocomplete + compile-time typo protection:
  const showBanner = flags.isEnabled("hero_banner");
  const bannerText = flags.getValue("hero_banner");

  return { showBanner, bannerText };
}
