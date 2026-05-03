/**
 * storage.js — Wrapper around chrome.storage.local with debounced writes.
 * @module storage
 */

const Storage = (() => {
  let _pendingWrite = null;
  let _writeTimer   = null;

  /**
   * Reads one or more keys from chrome.storage.local.
   * @param {string|string[]|null} keys - Key(s) to read, or null for all.
   * @returns {Promise<Object>}
   */
  async function get(keys = null) {
    try {
      return await chrome.storage.local.get(keys);
    } catch (error) {
      console.warn('[BrowserPet] Storage.get failed:', error.message);
      return {};
    }
  }

  /**
   * Writes data immediately to chrome.storage.local.
   * @param {Object} data
   * @returns {Promise<void>}
   */
  async function setImmediate(data) {
    try {
      await chrome.storage.local.set(data);
    } catch (error) {
      console.warn('[BrowserPet] Storage.setImmediate failed:', error.message);
    }
  }

  /**
   * Debounced write — batches writes and flushes at most every STORAGE_DEBOUNCE_MS.
   * @param {Object} data
   */
  function set(data) {
    _pendingWrite = { ...(_pendingWrite ?? {}), ...data };

    if (_writeTimer) return;

    _writeTimer = setTimeout(async () => {
      const toWrite  = _pendingWrite;
      _pendingWrite  = null;
      _writeTimer    = null;
      await setImmediate(toWrite);
    }, typeof STORAGE_DEBOUNCE_MS !== 'undefined' ? STORAGE_DEBOUNCE_MS : 5000);
  }

  /**
   * Removes one or more keys from storage.
   * @param {string|string[]} keys
   * @returns {Promise<void>}
   */
  async function remove(keys) {
    try {
      await chrome.storage.local.remove(keys);
    } catch (error) {
      console.warn('[BrowserPet] Storage.remove failed:', error.message);
    }
  }

  /**
   * Clears all extension storage. Use with caution.
   * @returns {Promise<void>}
   */
  async function clear() {
    try {
      await chrome.storage.local.clear();
    } catch (error) {
      console.warn('[BrowserPet] Storage.clear failed:', error.message);
    }
  }

  return { get, set, setImmediate, remove, clear };
})();
