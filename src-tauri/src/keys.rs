//! Key management.
//!
//! A random 256-bit database key encrypts the SQLCipher database. That key is never
//! stored in clear next to the data:
//!
//! * **PIN set** – the key is wrapped with AES-256-GCM under a key derived from the PIN
//!   with Argon2id (64 MiB, 3 passes). Without the PIN the database cannot be opened.
//! * **No PIN** – the key is held by the OS: Windows Credential Manager (DPAPI-protected,
//!   tied to the Windows user). On Android it is stored in the app's private sandbox,
//!   which other apps cannot read.
//! * **Biometric (Android)** – an extra copy is kept in the app sandbox and released only
//!   after the system biometric prompt succeeds. This is a convenience layer with the same
//!   strength as the no-PIN mode; the PIN remains the strong factor.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use zeroize::Zeroizing;

use crate::vault::Error;

pub type DbKey = Zeroizing<[u8; 32]>;

#[derive(Serialize, Deserialize, Default)]
pub struct KeyFile {
    pub version: u8,
    pub pin: bool,
    /// Argon2 salt (base64), PIN mode only.
    pub salt: Option<String>,
    /// nonce(12) || ciphertext — the wrapped DB key, PIN mode only.
    pub wrapped: Option<String>,
    pub biometric: bool,
    /// The PIN is exactly 6 digits, so the lock screen can unlock on the 6th digit.
    /// Missing in vaults made before 6-digit PINs (those may be 4–8 digits).
    #[serde(default)]
    pub pin6: bool,
}

pub fn key_file(dir: &Path) -> PathBuf {
    dir.join("vault.json")
}

pub fn read_key_file(dir: &Path) -> Result<Option<KeyFile>, Error> {
    let p = key_file(dir);
    if !p.exists() {
        return Ok(None);
    }
    let s = std::fs::read_to_string(p)?;
    Ok(Some(serde_json::from_str(&s)?))
}

pub fn write_key_file(dir: &Path, kf: &KeyFile) -> Result<(), Error> {
    // Write-then-rename so a crash never leaves a half-written key file.
    let tmp = dir.join("vault.json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(kf)?)?;
    std::fs::rename(tmp, key_file(dir))?;
    Ok(())
}

pub fn random_key() -> DbKey {
    let mut k = Zeroizing::new([0u8; 32]);
    rand::rngs::OsRng.fill_bytes(&mut k[..]);
    k
}

fn kek_from_pin(pin: &str, salt: &[u8]) -> Result<Zeroizing<[u8; 32]>, Error> {
    let params =
        Params::new(64 * 1024, 3, 1, Some(32)).map_err(|e| Error::Crypto(e.to_string()))?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut out = Zeroizing::new([0u8; 32]);
    argon
        .hash_password_into(pin.as_bytes(), salt, &mut out[..])
        .map_err(|e| Error::Crypto(e.to_string()))?;
    Ok(out)
}

pub fn wrap_with_pin(key: &DbKey, pin: &str) -> Result<(String, String), Error> {
    let mut salt = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut salt);
    let kek = kek_from_pin(pin, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&kek[..]).map_err(|e| Error::Crypto(e.to_string()))?;
    let mut nonce = [0u8; 12];
    rand::rngs::OsRng.fill_bytes(&mut nonce);
    let ct = cipher
        .encrypt(Nonce::from_slice(&nonce), &key[..])
        .map_err(|e| Error::Crypto(e.to_string()))?;
    let mut blob = nonce.to_vec();
    blob.extend_from_slice(&ct);
    Ok((B64.encode(salt), B64.encode(blob)))
}

/// Returns None when the PIN is wrong (authentication tag mismatch).
pub fn unwrap_with_pin(kf: &KeyFile, pin: &str) -> Result<Option<DbKey>, Error> {
    let salt = B64
        .decode(kf.salt.as_deref().unwrap_or_default())
        .map_err(|e| Error::Crypto(e.to_string()))?;
    let blob = B64
        .decode(kf.wrapped.as_deref().unwrap_or_default())
        .map_err(|e| Error::Crypto(e.to_string()))?;
    if blob.len() < 12 + 16 {
        return Err(Error::Crypto("key file damaged".into()));
    }
    let kek = kek_from_pin(pin, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&kek[..]).map_err(|e| Error::Crypto(e.to_string()))?;
    match cipher.decrypt(Nonce::from_slice(&blob[..12]), &blob[12..]) {
        Ok(pt) => {
            let pt = Zeroizing::new(pt);
            if pt.len() != 32 {
                return Err(Error::Crypto("key file damaged".into()));
            }
            let mut k = Zeroizing::new([0u8; 32]);
            k.copy_from_slice(&pt);
            Ok(Some(k))
        }
        Err(_) => Ok(None),
    }
}

/* ── Device-held key (no PIN) ───────────────────────────────────── */

#[cfg(windows)]
mod device {
    use super::*;
    const SERVICE: &str = "app.pocket.finance";

    pub fn store(_dir: &Path, name: &str, key: &DbKey) -> Result<(), Error> {
        let e = keyring::Entry::new(SERVICE, name).map_err(|e| Error::Crypto(e.to_string()))?;
        e.set_password(&hex::encode(&key[..]))
            .map_err(|e| Error::Crypto(e.to_string()))
    }
    pub fn load(_dir: &Path, name: &str) -> Result<Option<DbKey>, Error> {
        let e = keyring::Entry::new(SERVICE, name).map_err(|e| Error::Crypto(e.to_string()))?;
        match e.get_password() {
            Ok(h) => {
                let h = Zeroizing::new(h);
                let v = Zeroizing::new(
                    hex::decode(h.as_str()).map_err(|e| Error::Crypto(e.to_string()))?,
                );
                let mut k = Zeroizing::new([0u8; 32]);
                k.copy_from_slice(&v[..32]);
                Ok(Some(k))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(Error::Crypto(e.to_string())),
        }
    }
    pub fn delete(_dir: &Path, name: &str) -> Result<(), Error> {
        if let Ok(e) = keyring::Entry::new(SERVICE, name) {
            let _ = e.delete_credential();
        }
        Ok(())
    }
}

/// Android / other platforms: the app-private data directory (sandboxed per app).
#[cfg(not(windows))]
mod device {
    use super::*;

    fn path(dir: &Path, name: &str) -> PathBuf {
        dir.join(format!("{name}.key"))
    }
    pub fn store(dir: &Path, name: &str, key: &DbKey) -> Result<(), Error> {
        let p = path(dir, name);
        std::fs::write(&p, &key[..])?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600))?;
        }
        Ok(())
    }
    pub fn load(dir: &Path, name: &str) -> Result<Option<DbKey>, Error> {
        let p = path(dir, name);
        if !p.exists() {
            return Ok(None);
        }
        let v = Zeroizing::new(std::fs::read(p)?);
        if v.len() != 32 {
            return Err(Error::Crypto("device key damaged".into()));
        }
        let mut k = Zeroizing::new([0u8; 32]);
        k.copy_from_slice(&v);
        Ok(Some(k))
    }
    pub fn delete(dir: &Path, name: &str) -> Result<(), Error> {
        let p = path(dir, name);
        if p.exists() {
            // Overwrite before unlinking (best effort; flash storage may still retain blocks).
            let _ = std::fs::write(&p, [0u8; 32]);
            std::fs::remove_file(p)?;
        }
        Ok(())
    }
}

pub use device::{delete as device_delete, load as device_load, store as device_store};

pub const DEVICE_KEY: &str = "pocket-device-key";
pub const BIO_KEY: &str = "pocket-biometric-key";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pin_wrap_round_trip_and_wrong_pin() {
        let key = random_key();
        let (salt, wrapped) = wrap_with_pin(&key, "2468").unwrap();
        let kf = KeyFile {
            version: 1,
            pin: true,
            salt: Some(salt),
            wrapped: Some(wrapped),
            biometric: false,
            pin6: false,
        };
        let back = unwrap_with_pin(&kf, "2468")
            .unwrap()
            .expect("correct PIN unlocks");
        assert_eq!(&back[..], &key[..]);
        assert!(
            unwrap_with_pin(&kf, "1357").unwrap().is_none(),
            "wrong PIN is rejected"
        );
    }
}
