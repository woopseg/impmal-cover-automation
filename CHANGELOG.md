# Changelog

## 0.1.1
- Added explicit diagnostics for Take Cover interception and socket delivery.
- Made primary-GM detection resilient when Foundry temporarily reports no active GM.
- Uses Foundry's numeric OWNER permission constant when validating player requests.

## 0.1.2
- Added an in-module Token Action HUD compatibility guard for the Imperium Maledictum adapter's multi-token context-menu crash.
- The guard wraps only the adapter callback that assumes `hudManager.actor` exists; it does not edit or replace Token Action HUD files.
- Added diagnostics confirming installation and skipped multi-token context-menu callbacks.


## 0.1.3
- Replaced player-to-GM socket requests with GM-only whispered ChatMessages.
- Players now select Light / Medium / Heavy Cover before sending the request.
- The active GM receives a private chat message and an approval/rejection dialog.
- Added request IDs, duplicate processing protection, validation, and diagnostics.

## 0.1.4
- Added Apex Imperialis styling for the cover selection, GM approval, and turn-start cover confirmation dialogs.
- The styling is isolated to Cover Automation dialogs and activates only while the Apex Imperialis skin is enabled.
- No cover request, approval, effect, or combat-turn logic changed.


## 0.1.5
- Migrated all Cover Automation prompts from deprecated ApplicationV1 Dialog to Foundry DialogV2.
- Added a per-client theme adapter that detects Foundry light/dark mode, reads known theme CSS variables and computed interface styles, and refreshes open dialogs when client theme settings or body theme classes change.
- Added support for Apex Imperialis palette variables without making Apex a dependency.
- Replaced the native select with a custom keyboard-accessible dropdown so the expanded list no longer uses browser/OS menu styling.
- Added fallback palettes for light, dark, and themes that do not expose usable theme variables.
- Added release-workflow validation for module paths, manifest JSON, version, ID, and direct non-blob download URLs.


## 0.1.6
- Fixed the cover type selector markup not being reliably preserved by DialogV2: dialog content is now passed as a plain HTMLDivElement rather than a string, avoiding HTML cleaning of interactive control markup.
- Added a release-workflow guard to ensure the trusted DOM content path remains in place.

## 0.1.7
- Fixed `config.content element must have no attributes` (DOM content for DialogV2 must be a bare element). Superseded by 0.1.8.
- A cover request whisper uses the message author as the requester instead of the forgeable `requesterId` flag.

## 0.1.8
- Removed the custom theme adapter, the stylesheet and the custom button-based dropdown added in 0.1.4-0.1.6. They re-implemented what Foundry themes (Apex Imperialis, light/dark) already do for every window, overrode those themes, and the DOM content they needed made DialogV2 throw.
- Back to the 0.1.3 interface: a native Light / Medium / Heavy Cover `<select>`, now in DialogV2 windows (the deprecated ApplicationV1 `Dialog` is gone). Themes restyle these windows and the select as they do all others.
- Cover logic is unchanged from 0.1.3 (plus the author check from 0.1.7).

## 0.2.0
- The task queue no longer waits for dialogs. Dialogs (GM approval, turn-start cover check, NPC cover choice) are awaited outside the queue; only the effect and flag changes are queued. An unanswered dialog can no longer block the clean-up at the end of combat. A cover check answered after combat ended or after the effect was removed is ignored.
- Token Action HUD guard rewritten: it no longer looks for the adapter's source text. Every handler of `tokenActionHudCoreActionContextMenu` is wrapped, and an error is ignored (and logged) only when no single actor is selected. With one actor selected nothing changes. Works across TAH / adapter updates.
- All texts are localised: English (`lang/en.json`) and Russian (`lang/ru.json`). Other languages fall back to English.
