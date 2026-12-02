// Shell lifecycle decisions. Electron main applies the effects; it does not
// decide them. Port 4247 is the operator's other checkout and is never chosen.

export const RESERVED_PORT = 4247;
export const GLOBAL_SHORTCUT = 'CommandOrControl+Alt+I';
export const REVEAL_TRIGGERS = Object.freeze([
  'menu-open',
  'shortcut',
  'iahp-open',
  'second-launch',
]);

export function choosePort(port) {
  if (port === undefined || port === null || String(port).trim() === '') {
    throw new Error('iahp shell: IAHP_SERVER_PORT must be set');
  }
  const n = Number(String(port).trim());
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`iahp shell: refusing port ${port}`);
  }
  if (n === RESERVED_PORT) {
    throw new Error('iahp shell: refusing port 4247');
  }
  return n;
}

export function menuItems() {
  return [
    { label: 'Open', trigger: 'menu-open' },
    { label: 'Quit', trigger: 'quit' },
  ];
}

export function parseArgs(argv) {
  // Electron's second-instance argv shifts the entry script past argv[1]
  // whenever a flag occupies that slot. The script path is not a command.
  const rest = argv.slice(2).filter((arg) => {
    const text = String(arg);
    if (text.startsWith('-')) return false;
    return text !== 'main.mjs' && !text.endsWith('/main.mjs') && !text.endsWith('\\main.mjs');
  });
  const parsed = { command: 'boot', trigger: null };
  for (const arg of rest) {
    if (arg === 'open') {
      parsed.command = 'reveal';
      parsed.trigger = 'iahp-open';
    } else if (arg === 'menu-open') {
      parsed.command = 'reveal';
      parsed.trigger = 'menu-open';
    } else if (arg === 'shortcut') {
      parsed.command = 'reveal';
      parsed.trigger = 'shortcut';
    } else if (arg === 'second-launch') {
      parsed.command = 'reveal';
      parsed.trigger = 'second-launch';
    } else if (arg === 'hide') {
      parsed.command = 'hide';
      parsed.trigger = null;
    } else if (arg === 'quit') {
      parsed.command = 'quit';
      parsed.trigger = null;
    } else {
      throw new Error(`iahp shell: unknown argument ${arg}`);
    }
  }
  return parsed;
}

/** One path for every way the dashboard is revealed. Never starts a server. Never shows usage. */
export function revealDecision(trigger) {
  if (!REVEAL_TRIGGERS.includes(trigger)) {
    throw new Error(`iahp shell: unknown trigger ${trigger}`);
  }
  return { action: 'reveal', trigger, effects: ['show'] };
}

/** Tray click. Distinct from Open. Never starts a server. Never shows the dashboard. */
export function usageDecision() {
  return { action: 'usage', trigger: 'tray-click', effects: ['show-usage'] };
}

export function createShell(port) {
  const chosen = choosePort(port);
  const shell = {
    port: chosen,
    serverUp: false,
    visible: false,
    usageVisible: false,
    running: false,
    serversStarted: 0,
    lastTrigger: null,
    decisions: [],
    reveal(trigger) {
      const decision = revealDecision(trigger);
      shell.visible = true;
      shell.lastTrigger = trigger;
      shell.decisions.push(decision);
      return decision;
    },
    secondLaunch() {
      return shell.reveal('second-launch');
    },
    usage() {
      const decision = usageDecision();
      shell.usageVisible = true;
      shell.lastTrigger = decision.trigger;
      shell.decisions.push(decision);
      return decision;
    },
    hide() {
      shell.visible = false;
      const decision = { action: 'hide', trigger: null, effects: ['hide'] };
      shell.decisions.push(decision);
      return decision;
    },
    hideUsage() {
      shell.usageVisible = false;
      const decision = { action: 'hide-usage', trigger: null, effects: ['hide-usage'] };
      shell.decisions.push(decision);
      return decision;
    },
    quit() {
      const started = shell.serverUp;
      shell.serverUp = false;
      shell.visible = false;
      shell.running = false;
      const decision = {
        action: 'quit',
        trigger: null,
        effects: started ? ['stop-server', 'quit-shell'] : ['quit-shell'],
      };
      shell.decisions.push(decision);
      return decision;
    },
    boot(trigger) {
      if (shell.running) {
        return shell.reveal(trigger || 'second-launch');
      }
      shell.serverUp = true;
      shell.running = true;
      shell.visible = true;
      shell.serversStarted += 1;
      const decision = {
        action: 'boot',
        trigger: trigger || null,
        effects: ['start-server', 'show'],
      };
      shell.decisions.push(decision);
      return decision;
    },
    handleArgv(argv) {
      const parsed = parseArgs(argv);
      if (!shell.running) {
        if (parsed.command === 'quit') return shell.quit();
        if (parsed.command === 'hide') return shell.hide();
        return shell.boot(parsed.trigger);
      }
      if (parsed.command === 'hide') return shell.hide();
      if (parsed.command === 'quit') return shell.quit();
      return shell.reveal(parsed.trigger || 'second-launch');
    },
  };
  return shell;
}
