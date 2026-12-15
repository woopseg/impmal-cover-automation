/**
 * Token Action HUD – Imperium Maledictum compatibility guard.
 *
 * The Imperium Maledictum adapter (1.3.0) registers a tokenActionHudCoreActionContextMenu handler that
 * assumes hudManager.actor is always present. TAH Core also fires this hook for multi-token selections,
 * where actor is null, so the handler throws.
 *
 * Every handler of that hook is wrapped so that an error is swallowed (and logged) ONLY when no single
 * actor is selected. With one actor selected the handler runs and fails exactly as it would without this
 * module. Nothing depends on the adapter's source code or version, so a TAH update can neither break the
 * guard nor be broken by it. No third-party files are modified.
 */
const COVER_AUTOMATION_ID = "impmal-cover-automation";
const TAH_CONTEXT_HOOK = "tokenActionHudCoreActionContextMenu";
const GUARD_MARK = Symbol.for("impmal-cover-automation.tahGuard");

const tahLog = (...args) => console.log(`${COVER_AUTOMATION_ID} | TAH compatibility |`, ...args);

function guard(fn) {
  if (typeof fn !== "function" || fn[GUARD_MARK]) return fn;
  const wrapped = function(items, hudManager, ...rest) {
    try {
      const result = fn.call(this, items, hudManager, ...rest);
      // Async handlers fail through their promise.
      if (result && typeof result.catch === "function" && !hudManager?.actor) {
        return result.catch(error => tahLog("ignored an error of a context-menu handler (no single actor selected)", error?.message));
      }
      return result;
    } catch (error) {
      if (hudManager?.actor) throw error;
      tahLog("ignored an error of a context-menu handler (no single actor selected)", error?.message);
    }
  };
  Object.defineProperty(wrapped, GUARD_MARK, { value: true });
  return wrapped;
}

/** Handlers that were registered before this module (Hooks.events is the registry Foundry itself uses). */
function guardRegistered() {
  const registry = Hooks.events;
  const list = registry instanceof Map ? registry.get(TAH_CONTEXT_HOOK) : registry?.[TAH_CONTEXT_HOOK];
  if (!Array.isArray(list)) return 0;
  let n = 0;
  for (const entry of list) {
    if (entry && typeof entry.fn === "function" && !entry.fn[GUARD_MARK]) {
      entry.fn = guard(entry.fn);
      n++;
    }
  }
  return n;
}

function install() {
  if (typeof Hooks?.on !== "function") return tahLog("Hooks.on is unavailable, guard not installed");

  // Handlers registered later (the adapter registers after TAH Core announces its API): wrap on registration.
  // The replacement is a pass-through for every other hook.
  if (!Hooks.on[GUARD_MARK]) {
    const originalOn = Hooks.on;
    const patchedOn = function(hook, fn, ...args) {
      return originalOn.call(this, hook, hook === TAH_CONTEXT_HOOK ? guard(fn) : fn, ...args);
    };
    Object.defineProperty(patchedOn, GUARD_MARK, { value: true });
    Hooks.on = patchedOn;
  }

  // Handlers registered earlier, and a second pass once everything has loaded, in case the registry
  // changed shape or a handler was added by a path that bypasses Hooks.on.
  const first = guardRegistered();
  Hooks.once("ready", () => {
    const later = guardRegistered();
    if (later) tahLog("guarded handlers found at ready", later);
  });
  tahLog("guard installed", { guardedAlready: first });
}

install();
