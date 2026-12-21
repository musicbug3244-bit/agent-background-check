// stores.js — where the page keeps the visitor's pins, vouch log and signing key.
//
// Everything stays in this browser, for this site only. The signing key is created by
// the browser as non-extractable, so even this page's own code cannot read the private
// half; it can only ask the browser to sign with it.

import { canonicalJson, sha256Hex } from "./trust-check.js";

/**
 * A small key-value store over localStorage, with an in-memory stand-in where there is
 * none (Node tests, or a browser that blocks storage).
 */
export class LocalStore {
  constructor(storage) {
    this.storage = storage || LocalStore.available();
    this.memory = new Map();
  }

  static available() {
    try {
      const storage = globalThis.localStorage;
      const probe = "abc.probe";
      storage.setItem(probe, "1");
      storage.removeItem(probe);
      return storage;
    } catch {
      return null;
    }
  }

  read(key, fallback) {
    try {
      const text = this.storage ? this.storage.getItem(key) : this.memory.get(key);
      return text ? JSON.parse(text) : fallback;
    } catch {
      return fallback;
    }
  }

  write(key, value) {
    const text = JSON.stringify(value);
    if (this.storage) {
      this.storage.setItem(key, text);
    } else {
      this.memory.set(key, text);
    }
  }
}

/**
 * The visitor's ECDSA P-256 signing key, kept in IndexedDB as a non-extractable
 * CryptoKey. Without IndexedDB (Node tests), the key lives for the page's lifetime.
 */
export class SignerKey {
  static DB = "agent-background-check";
  static STORE = "keys";
  static ID = "signer";

  constructor() {
    this.pair = null;
  }

  /**
   * Return the key pair, creating it the first time.
   *
   * :return: A promise of the CryptoKeyPair.
   */
  async get() {
    if (this.pair) {
      return this.pair;
    }
    const saved = await SignerKey.load();
    if (saved) {
      this.pair = saved;
      return saved;
    }
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    await SignerKey.save(pair);
    this.pair = pair;
    return pair;
  }

  /**
   * Tell whether a key already exists, without creating one.
   *
   * :return: A promise of true or false.
   */
  async exists() {
    return Boolean(this.pair || await SignerKey.load());
  }

  static open() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        resolve(null);
        return;
      }
      const request = indexedDB.open(SignerKey.DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(SignerKey.STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  static async load() {
    try {
      const db = await SignerKey.open();
      if (!db) {
        return null;
      }
      return await new Promise((resolve) => {
        const request = db.transaction(SignerKey.STORE, "readonly").objectStore(SignerKey.STORE).get(SignerKey.ID);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  static async save(pair) {
    try {
      const db = await SignerKey.open();
      if (!db) {
        return;
      }
      await new Promise((resolve, reject) => {
        const transaction = db.transaction(SignerKey.STORE, "readwrite");
        transaction.objectStore(SignerKey.STORE).put(pair, SignerKey.ID);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
      });
    } catch {
      // The key then lasts for this page only.
    }
  }
}

/**
 * The append-only log of vouches this browser issued. Each entry holds the hash of the
 * one before it, so removing or changing an entry breaks every hash after it.
 */
export class VouchLog {
  static KEY = "abc.vouch-log.v1";

  constructor(store) {
    this.store = store;
  }

  entries() {
    const list = this.store.read(VouchLog.KEY, []);
    return Array.isArray(list) ? list : [];
  }

  /**
   * Append a vouch.
   *
   * :param vouch: The signed vouch.
   * :return: A promise of the new entry.
   */
  async append(vouch) {
    const list = this.entries();
    const previous = list.length ? list[list.length - 1].hash : "sha256:genesis";
    const hash = `sha256:${await sha256Hex(canonicalJson({ previous: previous, vouch: vouch }))}`;
    const entry = { n: list.length + 1, previous: previous, hash: hash, vouch: vouch };
    list.push(entry);
    this.store.write(VouchLog.KEY, list);
    return entry;
  }

  /**
   * Check that every entry's hash still matches.
   *
   * :return: A promise of {ok, broken} where broken is the first bad entry number.
   */
  async verify() {
    let previous = "sha256:genesis";
    for (const entry of this.entries()) {
      const hash = `sha256:${await sha256Hex(canonicalJson({ previous: previous, vouch: entry.vouch }))}`;
      if (entry.previous !== previous || entry.hash !== hash) {
        return { ok: false, broken: entry.n };
      }
      previous = entry.hash;
    }
    return { ok: true, broken: null };
  }
}
