import * as vscode from 'vscode';
import { STEP_TIMEOUT_MS, withDeadline } from './deadline';
import { KEY_VENDORS, KeyVendor, PROVIDERS, validateKey } from './vendors';

const PREFIX = 'ponder.apiKey.';
/** Step 1 stored the Anthropic key under this name. */
const LEGACY_ANTHROPIC_ID = 'ponder.anthropicApiKey';

const idOf = (vendor: KeyVendor) => PREFIX + vendor;

const KEYCHAIN_ERROR =
  "Ponder: Can't access your OS keychain, so API keys can't be saved or removed. " +
  'On Linux, install and unlock a keyring (e.g. gnome-keyring), then try again.';

/** Runs a SecretStorage call; on failure explains the keychain problem instead of rejecting. */
async function withKeychain<T>(op: () => Thenable<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    console.error('[Ponder] SecretStorage failed:', err);
    void vscode.window.showErrorMessage(KEYCHAIN_ERROR);
    return { ok: false };
  }
}

/** Stores one API key per vendor in VS Code SecretStorage (OS keychain). Never in settings. */
export class ApiKeyStore {
  constructor(private readonly secrets: vscode.SecretStorage) {}

  get(vendor: KeyVendor): Thenable<string | undefined> {
    // A keychain that never answers (e.g. a locked keyring) must not hold up a question.
    return withDeadline(Promise.resolve(this.secrets.get(idOf(vendor))), STEP_TIMEOUT_MS);
  }

  async storedVendors(): Promise<Set<KeyVendor>> {
    const values = await Promise.all(KEY_VENDORS.map((v) => this.get(v)));
    return new Set(KEY_VENDORS.filter((_, i) => values[i] !== undefined));
  }

  /** Fires when any Ponder key is set or cleared, including from another VS Code window. */
  onDidChange(listener: () => void): vscode.Disposable {
    return this.secrets.onDidChange((e) => {
      if (e.key.startsWith(PREFIX)) listener();
    });
  }

  /** Moves a key saved by an earlier version to its per-vendor slot. */
  async migrate(): Promise<void> {
    const legacy = await this.secrets.get(LEGACY_ANTHROPIC_ID);
    if (legacy === undefined) return;
    if ((await this.get('anthropic')) === undefined) await this.secrets.store(idOf('anthropic'), legacy);
    await this.secrets.delete(LEGACY_ANTHROPIC_ID);
  }

  /**
   * Asks for a key (and first which vendor, unless given). Confirms before replacing
   * a saved key. Returns the vendor whose key was stored.
   */
  async promptAndStore(vendor?: KeyVendor): Promise<KeyVendor | undefined> {
    const read = await withKeychain(() => this.storedVendors());
    if (!read.ok) return undefined;
    const stored = read.value;
    vendor ??= await pickVendor(KEY_VENDORS, stored, 'Ponder: Which provider is this API key for?');
    if (!vendor) return undefined;

    const info = PROVIDERS[vendor];
    if (stored.has(vendor)) {
      const replace = await vscode.window.showWarningMessage(
        `Replace the saved ${info.label} key?`,
        { modal: true, detail: 'Ponder keeps one key per provider. The current key will be deleted.' },
        'Replace',
      );
      if (replace !== 'Replace') return undefined;
    }

    const input = await vscode.window.showInputBox({
      title: `Ponder: ${info.label} API key`,
      prompt: `${info.destination} The key is stored in your OS keychain, never in settings.`,
      placeHolder: info.keyPlaceholder,
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) => validateKey(vendor, value),
    });
    if (input === undefined) return undefined;
    const saved = await withKeychain(() => this.secrets.store(idOf(vendor), input.trim()));
    return saved.ok ? vendor : undefined;
  }

  /** Asks which stored key to remove. Returns the vendor whose key was removed. */
  async promptAndClear(): Promise<KeyVendor | undefined> {
    const read = await withKeychain(() => this.storedVendors());
    if (!read.ok) return undefined;
    const stored = read.value;
    if (stored.size === 0) {
      vscode.window.showInformationMessage('Ponder: No API keys are stored.');
      return undefined;
    }
    const vendor = await pickVendor([...stored], stored, 'Ponder: Remove which API key?');
    if (!vendor) return undefined;
    const removed = await withKeychain(() => this.secrets.delete(idOf(vendor)));
    return removed.ok ? vendor : undefined;
  }
}

async function pickVendor(
  vendors: readonly KeyVendor[],
  stored: ReadonlySet<KeyVendor>,
  title: string,
): Promise<KeyVendor | undefined> {
  const picked = await vscode.window.showQuickPick(
    vendors.map((vendor) => ({
      label: PROVIDERS[vendor].label,
      description: stored.has(vendor) ? '$(key) key saved' : undefined,
      detail: PROVIDERS[vendor].destination,
      vendor,
    })),
    { title, ignoreFocusOut: true },
  );
  return picked?.vendor;
}
