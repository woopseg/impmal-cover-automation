# Imperium Maledictum – Cover Automation

Version: 0.1.4  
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
- When Apex Imperialis is active, the three Cover Automation dialogs use its dark plate, brass and rust visual language. Without Apex Imperialis, the dialogs retain Foundry's default appearance.

## Installation

1. Extract this folder into `Data/modules/` so the final path is `Data/modules/impmal-cover-automation/`.
2. In Foundry, enable **Imperium Maledictum – Cover Automation**.
3. Ensure Imperium Maledictum 4.1.0+ and Token Action HUD – Imperium Maledictum are enabled.
4. Use **Take Cover** from Token Action HUD.

## Important test note

This build has been syntax-checked against the supplied Imperium Maledictum 4.1.0 and Token Action HUD source. It has not yet been run inside a live Foundry world. Test first in a copy of the world, especially multi-token HUD rendering, player-to-GM whispered ChatMessage delivery, approval/rejection, combat end cleanup, and turn-change behavior.
