const MODULE_ID = "impmal-cover-automation";
const COVER_KEYS = ["lightCover", "mediumCover", "heavyCover"];
const FLAG = "managed";

let originalUseAction;
let taskQueue = Promise.resolve();
const handledTurnKeys = new Set();
const handledRequestIds = new Set();

function log(...args) {
  console.log(`${MODULE_ID} |`, ...args);
}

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

function coverDialogContent(content) {
  return `<div class="impmal-cover-dialog">${content}</div>`;
}

function chooseCoverDialog({ actor, requireApproval }) {
  return new Promise(resolve => {
    const options = COVER_KEYS.map(type =>
      `<option value="${type}">${foundry.utils.escapeHTML(coverLabel(type))}</option>`
    ).join("");
    const title = requireApproval ? "Запрос на укрытие" : "Выбор укрытия";
    const content = coverDialogContent(`
      <div class="impmal-cover-dialog__subject">${foundry.utils.escapeHTML(actor.name)}</div>
      <div class="form-group impmal-cover-dialog__field">
        <label>Тип укрытия</label>
        <select name="coverType">${options}</select>
      </div>
      ${requireApproval ? '<p class="impmal-cover-dialog__prompt">Разрешить персонажу занять укрытие?</p>' : ""}
    `);
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    new Dialog({
      title,
      content,
      buttons: requireApproval ? {
        approve: {
          label: "Одобрить",
          callback: html => finish({ approved: true, type: html.find('[name="coverType"]').val() })
        },
        reject: {
          label: "Отклонить",
          callback: () => finish({ approved: false })
        }
      } : {
        apply: {
          label: "Применить",
          callback: html => finish({ approved: true, type: html.find('[name="coverType"]').val() })
        }
      },
      default: requireApproval ? "approve" : "apply",
      close: () => finish(null)
    }).render(true);
  });
}

function chooseCoverTypeDialog(actor) {
  return new Promise(resolve => {
    const options = COVER_KEYS.map(type =>
      `<option value="${type}">${foundry.utils.escapeHTML(coverLabel(type))}</option>`
    ).join("");
    new Dialog({
      title: "Запрос укрытия",
      content: coverDialogContent(`
        <p class="impmal-cover-dialog__intro">Выберите тип укрытия для <strong>${foundry.utils.escapeHTML(actor.name)}</strong>.</p>
        <div class="form-group impmal-cover-dialog__field">
          <label>Тип укрытия</label>
          <select name="coverType">${options}</select>
        </div>
      `),
      buttons: {
        send: { label: "Отправить запрос Мастеру", callback: html => resolve(html.find('[name="coverType"]').val()) },
        cancel: { label: "Отмена", callback: () => resolve(null) }
      },
      default: "send",
      close: () => resolve(null)
    }).render(true);
  });
}

function approveCoverRequestDialog(actor, type, requester) {
  return new Promise(resolve => {
    new Dialog({
      title: "Запрос на укрытие от игрока",
      content: coverDialogContent(`
        <p class="impmal-cover-dialog__intro">Игрок <strong>${foundry.utils.escapeHTML(requester.name)}</strong> запрашивает укрытие для персонажа <strong>${foundry.utils.escapeHTML(actor.name)}</strong>.</p>
        <div class="impmal-cover-dialog__subject">
          <span>Выбранный тип</span>
          <strong>${foundry.utils.escapeHTML(coverLabel(type))}</strong>
        </div>
        <p class="impmal-cover-dialog__prompt">Одобрить запрос?</p>
      `),
      buttons: {
        approve: { label: "Одобрить", callback: () => resolve(true) },
        reject: { label: "Отклонить", callback: () => resolve(false) }
      },
      default: "approve",
      close: () => resolve(null)
    }).render(true);
  });
}

async function sendCoverRequestToGM(actor, type) {
  const activeGM = game.users?.activeGM;
  const gmIds = activeGM?.active ? [activeGM.id] : game.users.filter(user => user.isGM && user.active).map(user => user.id);
  if (!gmIds.length) {
    ui.notifications.error("Сейчас нет подключённого Мастера, которому можно отправить запрос.");
    log("cover request not sent: no active GM", { actorUuid: actor.uuid, type });
    return false;
  }

  const requestId = foundry.utils.randomID();
  const requester = game.user;
  const content = `<h3>Запрос на укрытие</h3>
    <p>Персонаж: <strong>${foundry.utils.escapeHTML(actor.name)}</strong></p>
    <p>Игрок: ${foundry.utils.escapeHTML(requester.name)}</p>
    <p>Тип укрытия: <strong>${foundry.utils.escapeHTML(coverLabel(type))}</strong></p>
    <p><em>Ожидает решения Мастера.</em></p>`;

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
    ui.notifications.info("Запрос на укрытие отправлен Мастеру в личное сообщение чата.");
    return true;
  } catch (error) {
    console.error(`${MODULE_ID} | failed to create whispered cover request`, error);
    ui.notifications.error("Не удалось отправить запрос Мастеру через чат. Проверьте права на отправку сообщений.");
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

  enqueue(async () => {
    const actor = await fromUuid(data.actorUuid);
    const requester = game.users.get(data.requesterId);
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
      ui.notifications.warn(`Запрос Take Cover отклонён: у пользователя нет прав владельца на ${actor.name}.`);
      return;
    }

    const approved = await approveCoverRequestDialog(actor, data.coverType, requester);
    if (approved === true) {
      await applyCover(actor, data.coverType);
      log("cover request approved", { requestId: data.requestId, actor: actor.name, coverType: data.coverType });
      await message.update({ [`flags.${MODULE_ID}.status`]: "approved" });
    } else if (approved === false) {
      log("cover request rejected by GM", { requestId: data.requestId, actor: actor.name });
      await message.update({ [`flags.${MODULE_ID}.status`]: "rejected" });
      ui.notifications.info(`Запрос укрытия для ${actor.name} отклонён.`);
    }
  });
}

function confirmStillInCover(actor) {
  return new Promise(resolve => {
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    new Dialog({
      title: "Проверка укрытия",
      content: coverDialogContent(`
        <p class="impmal-cover-dialog__intro">Остаётся ли <strong>${foundry.utils.escapeHTML(actor.name)}</strong> в укрытии?</p>
      `),
      buttons: {
        yes: { label: "Да, остаётся", callback: () => finish(true) },
        no: { label: "Нет, вышел из укрытия", callback: () => finish(false) }
      },
      default: "yes",
      close: () => finish(null)
    }).render(true);
  });
}

async function applyCover(actor, type, combat = game.combat) {
  if (!actor || !COVER_KEYS.includes(type)) return;
  const template = game.impmal?.config?.zoneEffects?.[type];
  if (!template) {
    ui.notifications.error(`Не найден штатный эффект укрытия: ${type}`);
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
    ui.notifications.warn(`Запрос Take Cover отклонён: у пользователя нет прав владельца на ${actor.name}.`);
    return;
  }

  const isPC = actor.type === "character";
  if (!isPC && actor.type !== "npc") {
    ui.notifications.warn(`Take Cover Automation не поддерживает тип актора: ${actor.type}`);
    return;
  }
  if (!isPC && !requester.isGM) {
    ui.notifications.warn("Только Мастер может назначать укрытие NPC.");
    return;
  }

  const choice = await chooseCoverDialog({ actor, requireApproval: isPC });
  if (!choice?.approved) {
    if (isPC && choice?.approved === false) ui.notifications.info(`Запрос укрытия для ${actor.name} отклонён.`);
    return;
  }
  await applyCover(actor, choice.type);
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
    if (stillCovered === false) {
      await effect.delete();
      ui.notifications.info(`${actor.name}: эффект укрытия снят.`);
    } else if (stillCovered === true) {
      await effect.setFlag(MODULE_ID, "lastPromptKey", key);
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
        ui.notifications.warn("Назначать укрытие NPC может только Мастер.");
        return;
      }
      const type = await chooseCoverTypeDialog(this);
      if (!type || !COVER_KEYS.includes(type)) return;
      return sendCoverRequestToGM(this, type);
    }

    if (!isPrimaryGM()) {
      ui.notifications.warn("Действия укрытия обрабатывает активный Мастер.");
      return;
    }
    return enqueue(() => handleTakeCover(this, game.user.id));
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
      if (combat.started) enqueue(() => handleTurnStart(combat));
      else enqueue(() => cleanupCombat(combat));
    }
  });
  Hooks.on("deleteCombat", combat => enqueue(() => cleanupCombat(combat)));
  Hooks.on("deleteCombatant", combatant => enqueue(() => cleanupRemovedCombatant(combatant)));

  log("ready; system", game.system.version);
});
