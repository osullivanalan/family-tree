// Optional privacy lock. When the site is built with FAMILY_PASSPHRASE set,
// tree.json and the photos travel as one AES-GCM encrypted blob; the key is
// derived from the passphrase with PBKDF2 (SHA-256). The unlocked key can be
// remembered on this device, in localStorage, so the passphrase is asked once.

const KEY_PREFIX = 'ost.key.';

// The key that opened the data, kept in memory for the record images that are fetched later.
let activeKey = null;

// A separately encrypted file (12 bytes of IV, then the ciphertext): returns its bytes.
export async function decryptFile(buffer) {
  if (!activeKey) throw new Error('The family tree is not unlocked');
  const u8 = new Uint8Array(buffer);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.subarray(0, 12) }, activeKey, u8.subarray(12));
}

function fromB64(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function lockSupported() {
  return typeof crypto !== 'undefined' && !!crypto.subtle;
}

async function deriveKey(passphrase, blob) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: fromB64(blob.salt), iterations: blob.iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, true, ['decrypt'],
  );
}

async function decrypt(key, blob) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(blob.iv) }, key, fromB64(blob.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

function storageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function storageSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
function storageDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

export async function tryRemembered(blob) {
  const saved = storageGet(KEY_PREFIX + blob.salt);
  if (!saved || !lockSupported()) return null;
  try {
    const key = await crypto.subtle.importKey('raw', fromB64(saved), { name: 'AES-GCM' }, false, ['decrypt']);
    const data = await decrypt(key, blob);
    activeKey = key;
    return data;
  } catch (e) {
    storageDel(KEY_PREFIX + blob.salt);
    return null;
  }
}

export async function unlockWith(passphrase, blob, remember) {
  const key = await deriveKey(passphrase, blob);
  const data = await decrypt(key, blob); // throws on a wrong passphrase
  activeKey = key;
  if (remember) storageSet(KEY_PREFIX + blob.salt, toB64(new Uint8Array(await crypto.subtle.exportKey('raw', key))));
  return data;
}

export function forgetDevice() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(KEY_PREFIX)) localStorage.removeItem(k);
    }
  } catch (e) { /* ignore */ }
}

// Draw the passphrase screen in `main` and resolve with the decrypted data.
export function lockScreen(main, blob, title) {
  return new Promise((resolve) => {
    if (!lockSupported()) {
      main.innerHTML = `<div class="lock"><div class="lock-card"><h1>${title}</h1>
        <p>This copy of the family tree is locked, and this browser cannot unlock it here. Open it in an up-to-date browser (Chrome, Edge, Safari or Firefox), from its web address or as a file on this device.</p></div></div>`;
      return;
    }
    main.innerHTML = `<div class="lock"><form class="lock-card" id="lock-form">
      <h1>${title}</h1>
      <p>This family tree is private. Enter the family passphrase to open it.</p>
      <label for="pass">Passphrase</label>
      <input class="field" id="pass" type="password" autocomplete="current-password" required>
      <label class="check"><input type="checkbox" id="remember" checked> Remember on this device</label>
      <button class="btn" type="submit" style="width:100%">Open the family tree</button>
      <p class="lock-error" id="lock-error" role="alert"></p>
    </form></div>`;
    const form = main.querySelector('#lock-form');
    const input = main.querySelector('#pass');
    const err = main.querySelector('#lock-error');
    const button = form.querySelector('button');
    input.focus();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      button.disabled = true;
      button.textContent = 'Opening…';
      try {
        const data = await unlockWith(input.value, blob, main.querySelector('#remember').checked);
        resolve(data);
      } catch (ex) {
        err.textContent = 'That passphrase did not open it. Check the spelling and try again.';
        button.disabled = false;
        button.textContent = 'Open the family tree';
        input.select();
      }
    });
  });
}
