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
