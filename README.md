# Imperium Maledictum – Cover Automation

Version: 0.2.0  
Foundry VTT: 14  
System: Imperium Maledictum 4.1.0+

## What it does

- Intercepts the system's `cover` combat action selected through Token Action HUD.
- Includes a compatibility guard for Token Action HUD – Imperium Maledictum 1.3.0: skips its actor-specific context menu callback when multiple tokens are selected, without modifying the HUD module files.
- Player Characters: the player chooses Light / Medium / Heavy Cover. The module sends a GM-only whispered ChatMessage; the active GM receives it in chat and gets an approval/rejection dialog. Rejection leaves the existing cover effect untouched.
- NPCs: the GM chooses Light / Medium / Heavy Cover and the effect is applied immediately.
- Uses the system's own `game.impmal.config.zoneEffects` definitions, preserving the system's ranged-only cover modifiers.
- At the start of each later turn for a combatant with a module-managed cover effect, the GM is asked whether the combatant is still in cover.
- Replacing cover removes only the previous effect created by this module. Manually applied effects are not removed.
- Removes module-managed cover effects when combat ends or the combatant is removed from combat.
- All prompts are standard Foundry DialogV2 windows with a native Light / Medium / Heavy Cover drop-down. They are styled by whatever theme is active (Foundry light/dark, Apex Imperialis, ...) like any other Foundry window; the module has no styling of its own.

## Installation

1. Extract this folder into `Data/modules/` so the final path is `Data/modules/impmal-cover-automation/`.
2. In Foundry, enable **Imperium Maledictum – Cover Automation**.
3. Ensure Imperium Maledictum 4.1.0+ and Token Action HUD – Imperium Maledictum are enabled.
4. Use **Take Cover** from Token Action HUD.

## Important test note

The module source and release manifest are validated by the GitHub Actions workflow. This build has not yet been visually tested inside a live Foundry world with third-party themes. Test first in a copy of the world, especially Foundry Light/Dark, Apex Imperialis, another installed theme, dropdown keyboard navigation, player-to-GM whispered ChatMessage delivery, approval/rejection, combat end cleanup, and turn-change behavior. Unknown themes fall back to their computed UI colors where possible and otherwise use a Foundry-style light/dark palette.
