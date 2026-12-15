const MODULE_ID = "impmal-cover-automation";
const COVER_KEYS = ["lightCover", "mediumCover", "heavyCover"];
const FLAG = "managed";

let originalUseAction;
let taskQueue = Promise.resolve();
const handledTurnKeys = new Set();
const handledRequestIds = new Set();

/** Localised string. Values inserted into HTML must go through `h` (escaped). */
const t = (key, data) => (data ? game.i18n.format(`COVER.${key}`, data) : game.i18n.localize(`COVER.${key}`));
const h = value => foundry.utils.escapeHTML(String(value ?? ""));

function log(...args) {
  console.log(`${MODULE_ID} |`, ...args);
}

// The queue serialises changes to effects and flags. Never await a dialog inside a queued task:
// a dialog nobody answers would block every later task, including the clean-up at the end of combat.
function enqueue(task) {
  taskQueue = taskQueue.then(task).catch(error => {
    console.error(`${MODULE_ID} | queued task failed`, error);
  });
  return taskQueue;
}

function isPrimaryGM() {
  if (!game.user?.isGM) return false;
  const activeGM = game.users?.activeGM;
  // Some hosted setups can briefly expose no activeGM during reconnect/startup.
  return !activeGM || activeGM.id === game.user.id;
}

function ownedCoverEffects(actor) {
  return actor.effects.filter(effect =>
    COVER_KEYS.includes(effect.getFlag(MODULE_ID, "coverType")) &&
    effect.getFlag(MODULE_ID, FLAG) === true
  );
}

function coverLabel(type) {
  const data = game.impmal?.config?.zoneEffects?.[type];
  return data?.name ? game.i18n.localize(data.name) : type;
}

/**
 * Dialogs are plain Foundry DialogV2 windows with ordinary form markup (a native <select>), the same
 * controls Foundry itself uses. Light/dark mode and skins such as Apex Imperialis restyle every
 * `.application`, so the dialogs follow the active theme without any styling of our own.
 */
function coverSelect(selectedType = COVER_KEYS[0]) {
  const options = COVER_KEYS.map(type =>
    `<option value="${type}"${type === selectedType ? " selected" : ""}>${foundry.utils.escapeHTML(coverLabel(type))}</option>`
  ).join("");
  return `<div class="form-group"><label>${t("CoverType")}</label><div class="form-fields"><select name="coverType">${options}</select></div></div>`;
}

function selectedCoverType(button) {
  const value = button?.form?.elements?.coverType?.value;
  return COVER_KEYS.includes(value) ? value : COVER_KEYS[0];
}

function showCoverDialog({ title, content, buttons }) {
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (!DialogV2?.wait) {
    ui.notifications.error(t("NeedDialogV2"));
    return Promise.resolve(null);
  }
  return DialogV2.wait({ window: { title }, content, buttons, modal: false, rejectClose: false });
}

function chooseCoverDialog({ actor, requireApproval }) {
  const title = requireApproval ? t("TitleApprove") : t("TitleChoose");
  const content = `<p><strong>${h(actor.name)}</strong></p>${coverSelect()}` +
    (requireApproval ? `<p>${t("AllowQuestion")}</p>` : "");
  const buttons = requireApproval ? [
    { action: "approve", label: t("Approve"), default: true,
      callback: (_event, button) => ({ approved: true, type: selectedCoverType(button) }) },
    { action: "reject", label: t("Reject"), callback: () => ({ approved: false }) }
  ] : [
    { action: "apply", label: t("Apply"), default: true,
      callback: (_event, button) => ({ approved: true, type: selectedCoverType(button) }) }
  ];
  return showCoverDialog({ title, content, buttons });
}

async function chooseCoverTypeDialog(actor) {
  const result = await showCoverDialog({
    title: t("TitleRequest"),
    content: `<p>${t("ChooseFor", { name: `<strong>${h(actor.name)}</strong>` })}</p>${coverSelect()}`,
    buttons: [
      { action: "send", label: t("SendToGM"), default: true,
        callback: (_event, button) => selectedCoverType(button) },
      { action: "cancel", label: t("Cancel"), callback: () => "__cancelled" }
    ]
  });
  return COVER_KEYS.includes(result) ? result : null;
}

function approveCoverRequestDialog(actor, type, requester) {
  return showCoverDialog({
    title: t("TitleFromPlayer"),
    content: `<p>${t("PlayerRequests", { player: `<strong>${h(requester.name)}</strong>`, name: `<strong>${h(actor.name)}</strong>` })}</p>` +
      `<p>${t("ChosenType")} <strong>${h(coverLabel(type))}</strong></p><p>${t("ApproveQuestion")}</p>`,
    buttons: [
      { action: "approve", label: t("Approve"), default: true, callback: () => true },
      { action: "reject", label: t("Reject"), callback: () => false }
    ]
  });
}

async function sendCoverRequestToGM(actor, type) {
  const activeGM = game.users?.activeGM;
  const gmIds = activeGM?.active ? [activeGM.id] : game.users.filter(user => user.isGM && user.active).map(user => user.id);
  if (!gmIds.length) {
    ui.notifications.error(t("NoGM"));
    log("cover request not sent: no active GM", { actorUuid: actor.uuid, type });
    return false;
  }

  const requestId = foundry.utils.randomID();
  const requester = game.user;
  const content = `<h3>${t("ChatTitle")}</h3>
    <p>${t("ChatActor")} <strong>${h(actor.name)}</strong></p>
    <p>${t("ChatPlayer")} ${h(requester.name)}</p>
    <p>${t("CoverType")}: <strong>${h(coverLabel(type))}</strong></p>
    <p><em>${t("ChatPending")}</em></p>`;

  try {
    const message = await ChatMessage.create({
      content,
      whisper: gmIds,
      speaker: ChatMessage.getSpeaker({ actor }),
      flags: {
        [MODULE_ID]: {
          type: "takeCoverRequest",
          requestId,
          actorUuid: actor.uuid,
          coverType: type,
          requesterId: requester.id,
          status: "pending"
        }
      }
    });
    log("cover request chat message created", { messageId: message?.id, requestId, actorUuid: actor.uuid, type, gmIds });
    ui.notifications.info(t("RequestSent"));
    return true;
  } catch (error) {
    console.error(`${MODULE_ID} | failed to create whispered cover request`, error);
    ui.notifications.error(t("RequestFailed"));
    return false;
  }
}

async function receiveCoverRequest(message) {
  if (!isPrimaryGM() || !message) return;
  const data = message.getFlag(MODULE_ID, "type") === "takeCoverRequest"
    ? message.flags?.[MODULE_ID]
    : null;
  if (!data || !data.requestId || handledRequestIds.has(data.requestId)) return;
  if (!Array.isArray(message.whisper) || !message.whisper.includes(game.user.id)) return;
  handledRequestIds.add(data.requestId);

  log("cover request whisper received", {
    messageId: message.id,
    requestId: data.requestId,
    actorUuid: data.actorUuid,
    coverType: data.coverType,
    requesterId: data.requesterId
  });

  // The GM's dialog is awaited outside the task queue: an unanswered dialog must not block other work.
  try {
    const actor = await fromUuid(data.actorUuid);
    // Trust the real author of the whisper, not the requesterId inside the flags, which any player can forge.
    const requester = message.author;
    if (!actor || !requester || !COVER_KEYS.includes(data.coverType)) {
      log("cover request invalid or stale", { requestId: data.requestId, actorFound: !!actor, requesterFound: !!requester, coverType: data.coverType });
      return;
    }
    if (actor.type !== "character") {
      log("cover request rejected: actor is not a PC", { requestId: data.requestId, actor: actor.name, actorType: actor.type });
      return;
    }
    if (!requester.isGM && !actor.testUserPermission(requester, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
      log("cover request rejected: requester lacks OWNER permission", { actor: actor.name, requester: requester.name });
      ui.notifications.warn(t("NotOwner", { name: actor.name }));
      return;
    }

    const approved = await approveCoverRequestDialog(actor, data.coverType, requester);
    if (approved === true) {
      await enqueue(() => applyCover(actor, data.coverType));
      log("cover request approved", { requestId: data.requestId, actor: actor.name, coverType: data.coverType });
      await message.update({ [`flags.${MODULE_ID}.status`]: "approved" });
    } else if (approved === false) {
      log("cover request rejected by GM", { requestId: data.requestId, actor: actor.name });
      await message.update({ [`flags.${MODULE_ID}.status`]: "rejected" });
      ui.notifications.info(t("Rejected", { name: actor.name }));
    }
  } catch (error) {
    console.error(`${MODULE_ID} | cover request failed`, error);
  }
}

function confirmStillInCover(actor) {
  return showCoverDialog({
    title: t("TitleStill"),
    content: `<p>${t("StillQuestion", { name: `<strong>${h(actor.name)}</strong>` })}</p>`,
    buttons: [
      { action: "yes", label: t("StillYes"), default: true, callback: () => true },
      { action: "no", label: t("StillNo"), callback: () => false }
    ]
  });
}

async function applyCover(actor, type, combat = game.combat) {
  if (!actor || !COVER_KEYS.includes(type)) return;
  const template = game.impmal?.config?.zoneEffects?.[type];
  if (!template) {
    ui.notifications.error(t("NoEffect", { type }));
    return;
  }

  const data = foundry.utils.deepClone(template);
  // The system template normally gates the effect behind combat.action === "cover".
  // The module has already adjudicated the action, so the effect must remain active
  // after the actor's action changes on later turns.
  foundry.utils.setProperty(data, "system.transferData.enableConditionScript", "");
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.${FLAG}`, true);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.coverType`, type);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.combatId`, combat?.id ?? null);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.createdBy`, game.user.id);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.lastPromptKey`, null);

  // Create first; only after success remove the previous module-owned effect.
  const created = await actor.createEmbeddedDocuments("ActiveEffect", [data]);
  const previous = ownedCoverEffects(actor).filter(effect => !created.some(item => item.id === effect.id));
  if (previous.length) await actor.deleteEmbeddedDocuments("ActiveEffect", previous.map(effect => effect.id));
  await actor.update({ "system.combat.action": "cover" });
  ui.notifications.info(`${actor.name}: ${coverLabel(type)}`);
}

async function handleTakeCover(actor, requesterId) {
  if (!isPrimaryGM()) return;
  const requester = game.users.get(requesterId);
  if (!requester || !actor) return;
  if (!requester.isGM && !actor.testUserPermission(requester, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
    log("request rejected: requester lacks OWNER permission", { actor: actor.name, requester: requester.name });
    ui.notifications.warn(t("NotOwner", { name: actor.name }));
    return;
  }

  const isPC = actor.type === "character";
  if (!isPC && actor.type !== "npc") {
    ui.notifications.warn(t("BadActorType", { type: actor.type }));
    return;
  }
  if (!isPC && !requester.isGM) {
    ui.notifications.warn(t("GMOnlyNPC"));
    return;
  }

  const choice = await chooseCoverDialog({ actor, requireApproval: isPC });
  if (!choice?.approved) {
    if (isPC && choice?.approved === false) ui.notifications.info(t("Rejected", { name: actor.name }));
    return;
  }
  await enqueue(() => applyCover(actor, choice.type));
}

async function handleTurnStart(combat) {
  if (!isPrimaryGM() || !combat?.started) return;
  const combatant = combat.combatant;
  const actor = combatant?.actor;
  if (!actor) return;
  const key = `${combat.id}:${combat.round}:${combat.turn}:${combatant.id}`;
  if (handledTurnKeys.has(key)) return;
  handledTurnKeys.add(key);

  const effects = ownedCoverEffects(actor).filter(effect => effect.getFlag(MODULE_ID, "combatId") === combat.id);
  for (const effect of effects) {
    if (effect.getFlag(MODULE_ID, "lastPromptKey") === key) continue;
    const stillCovered = await confirmStillInCover(actor);
    // The dialog may have stayed open while combat ended or the effect was removed by hand.
    if (!actor.effects.has(effect.id)) continue;
    if (stillCovered === false) {
      await enqueue(() => effect.delete());
      ui.notifications.info(t("CoverRemoved", { name: actor.name }));
    } else if (stillCovered === true) {
      await enqueue(() => effect.setFlag(MODULE_ID, "lastPromptKey", key));
    }
  }
}

async function cleanupCombat(combat) {
  if (!isPrimaryGM() || !combat) return;
  const actors = new Set(combat.combatants.map(combatant => combatant.actor).filter(Boolean));
  for (const actor of actors) {
    const effects = ownedCoverEffects(actor).filter(effect => effect.getFlag(MODULE_ID, "combatId") === combat.id);
    if (effects.length) await actor.deleteEmbeddedDocuments("ActiveEffect", effects.map(effect => effect.id));
  }
}

async function cleanupRemovedCombatant(combatant) {
  if (!isPrimaryGM() || !combatant?.actor) return;
  const actor = combatant.actor;
  const effects = ownedCoverEffects(actor).filter(effect => effect.getFlag(MODULE_ID, "combatId") === combatant.parent?.id);
  if (effects.length) await actor.deleteEmbeddedDocuments("ActiveEffect", effects.map(effect => effect.id));
}

function installActionInterception() {
  const ActorClass = CONFIG.Actor.documentClass;
  if (!ActorClass?.prototype?.useAction) {
    console.error(`${MODULE_ID} | Could not find ImpMal Actor.useAction; Take Cover interception not installed.`);
    return;
  }
  if (ActorClass.prototype.useAction.__coverAutomation) return;

  originalUseAction = ActorClass.prototype.useAction;
  const originalClearAction = ActorClass.prototype.clearAction;
  const wrapped = async function(action, ...args) {
    if (action !== "cover") return originalUseAction.call(this, action, ...args);
    log("Take Cover intercepted", { actor: this.name, type: this.type, user: game.user?.name, isGM: game.user?.isGM });

    if (!game.user.isGM) {
      if (this.type !== "character") {
        ui.notifications.warn(t("GMOnlyNPC"));
        return;
      }
      const type = await chooseCoverTypeDialog(this);
      if (!type || !COVER_KEYS.includes(type)) return;
      return sendCoverRequestToGM(this, type);
    }

    if (!isPrimaryGM()) {
      ui.notifications.warn(t("PrimaryGMOnly"));
      return;
    }
    // The dialog is not part of the task queue (see enqueue): only the state changes are queued.
    return handleTakeCover(this, game.user.id).catch(error => console.error(`${MODULE_ID} | Take Cover failed`, error));
  };
  wrapped.__coverAutomation = true;
  ActorClass.prototype.useAction = wrapped;
  log("Take Cover interception installed", { actorClass: ActorClass.name });

  // Token Action HUD toggles the selected action by calling clearAction when
  // the user clicks the already-selected action. For an active managed cover,
  // interpret that click as a new Take Cover request so the cover level can be
  // replaced rather than silently clearing the action.
  if (originalClearAction && !originalClearAction.__coverAutomation) {
    const clearWrapped = function(...args) {
      if (this.system?.combat?.action === "cover" && ownedCoverEffects(this).length) {
        return this.useAction("cover");
      }
      return originalClearAction.apply(this, args);
    };
    clearWrapped.__coverAutomation = true;
    ActorClass.prototype.clearAction = clearWrapped;
  }
}

Hooks.once("ready", () => {
  if (game.system.id !== "impmal") return;
  installActionInterception();

  Hooks.on("createChatMessage", message => {
    if (message.getFlag?.(MODULE_ID, "type") === "takeCoverRequest") {
      receiveCoverRequest(message);
    }
  });

  Hooks.on("updateCombat", (combat, changed) => {
    if ("turn" in changed || "round" in changed || "started" in changed) {
      if (combat.started) handleTurnStart(combat).catch(error => console.error(`${MODULE_ID} | turn check failed`, error));
      else enqueue(() => cleanupCombat(combat));
    }
  });
  Hooks.on("deleteCombat", combat => enqueue(() => cleanupCombat(combat)));
  Hooks.on("deleteCombatant", combatant => enqueue(() => cleanupRemovedCombatant(combatant)));

  log("ready; system", game.system.version);
});
