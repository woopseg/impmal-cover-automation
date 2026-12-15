/**
 * Token Action HUD – Imperium Maledictum compatibility patch.
 *
 * The 1.3.0 adapter registers a tokenActionHudCoreActionContextMenu handler
 * that assumes hudManager.actor is always present. TAH Core also fires this
 * hook for multi-token selections, where actor is null.
 *
 * We wrap only the adapter handler (identified by its distinctive source
 * expression) and skip its item-specific menu builder when there is no
 * single actor. No third-party files are modified.
 */
const COVER_AUTOMATION_ID = "impmal-cover-automation";
const TAH_CONTEXT_HOOK = "tokenActionHudCoreActionContextMenu";
const TAH_PATCH_MARK = "__impmalCoverAutomationTahGuard";

function tahLog(...args) {
  console.log(`${COVER_AUTOMATION_ID} | TAH compatibility |`, ...args);
}

function isImpmalTahContextHandler(fn) {
  if (typeof fn !== "function") return false;
  let source = "";
  try {
    source = Function.prototype.toString.call(fn);
  } catch (_error) {
    return false;
  }
  return source.includes("hudManager.actor.items.filter") &&
    source.includes("hudManager.actor");
}

function wrapImpmalTahContextHandler(fn) {
  if (!isImpmalTahContextHandler(fn) || fn[TAH_PATCH_MARK]) return fn;

  const wrapped = function(items, hudManager, ...rest) {
    // TAH Core invokes this hook for multi-token selections too. The
    // Imperium Maledictum adapter's context actions are item/actor-specific.
    if (!hudManager?.actor) {
      tahLog("skipped actor-specific context menu: no single actor selected");
      return;
    }
    if (!Array.isArray(items)) {
      tahLog("skipped actor-specific context menu: invalid items collection");
      return;
    }
    return fn.call(this, items, hudManager, ...rest);
  };

  Object.defineProperty(wrapped, TAH_PATCH_MARK, { value: true });
  tahLog("wrapped Imperium Maledictum context-menu handler");
  return wrapped;
}

function patchExistingTahHandlers() {
  const registry = Hooks?.events;
  if (!registry) return 0;

  const handlers = registry instanceof Map
    ? registry.get(TAH_CONTEXT_HOOK)
    : registry[TAH_CONTEXT_HOOK];
  if (!Array.isArray(handlers)) return 0;

  let patched = 0;
  for (const entry of handlers) {
    if (!entry || typeof entry !== "object" || typeof entry.fn !== "function") continue;
    const wrapped = wrapImpmalTahContextHandler(entry.fn);
    if (wrapped !== entry.fn) {
      entry.fn = wrapped;
      patched++;
    }
  }
  return patched;
}

function installTahCompatibilityPatch() {
  if (typeof Hooks?.on !== "function") {
    tahLog("Hooks.on unavailable; compatibility patch not installed");
    return;
  }

  // Catch the adapter's handler when it is registered later (after TAH Core
  // announces tokenActionHudCoreApiReady).
  if (!Hooks.on[TAH_PATCH_MARK]) {
    const originalOn = Hooks.on;
    const patchedOn = function(hook, fn, ...args) {
      if (hook === TAH_CONTEXT_HOOK) fn = wrapImpmalTahContextHandler(fn);
      return originalOn.call(this, hook, fn, ...args);
    };
    Object.defineProperty(patchedOn, TAH_PATCH_MARK, { value: true });
    Hooks.on = patchedOn;
  }

  // Also cover the case where the adapter registered before this module.
  const count = patchExistingTahHandlers();
  tahLog("compatibility patch installed", { existingHandlersPatched: count });
}

installTahCompatibilityPatch();
