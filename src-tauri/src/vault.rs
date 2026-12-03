//! Tauri commands: the native implementation of the `Repo` contract in src/data/repo.ts.

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;

use crate::db;
use crate::keys::{self, DbKey, KeyFile, BIO_KEY, DEVICE_KEY};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("database: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("crypto: {0}")]
    Crypto(String),
    #[error("invalid: {0}")]
    Invalid(String),
    #[error("vault is locked")]
    Locked,
}

// Commands return errors as strings to the webview.
impl Serialize for Error {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

type R<T> = Result<T, Error>;

pub struct VaultState {
    pub dir: PathBuf,
    pub conn: Mutex<Option<Connection>>,
    /// The database key while unlocked (zeroized on drop/lock). Needed to enable biometric unlock.
    pub key: Mutex<Option<DbKey>>,
}

impl VaultState {
    fn db_path(&self) -> PathBuf {
        self.dir.join("pocket.db")
    }
    fn opened(&self, conn: Connection, key: DbKey) {
        *self.conn.lock().unwrap() = Some(conn);
        *self.key.lock().unwrap() = Some(key);
    }
    fn closed(&self) {
        *self.conn.lock().unwrap() = None;
        *self.key.lock().unwrap() = None;
    }
    fn with<T>(&self, f: impl FnOnce(&mut Connection) -> R<T>) -> R<T> {
        let mut guard = self
            .conn
            .lock()
            .map_err(|_| Error::Invalid("state poisoned".into()))?;
        let conn = guard.as_mut().ok_or(Error::Locked)?;
        f(conn)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    exists: bool,
    locked: bool,
    pin_protected: bool,
    biometric_available: bool,
    /// Read from the plaintext key file, so the lock screen knows before the database opens.
    biometric_enabled: bool,
    /// Known PIN length (6) or null for older PINs of unknown length.
    pin_digits: Option<u8>,
    protection: String,
}

fn protection_text(pin: bool) -> String {
    let base = "SQLite encrypted with SQLCipher (AES-256)";
    if pin {
        format!("{base}; key wrapped by your PIN (Argon2id + AES-256-GCM)")
    } else if cfg!(windows) {
        format!("{base}; key held in Windows Credential Manager")
    } else {
        format!("{base}; key held in the app's private storage")
    }
}

#[tauri::command(async)]
pub fn vault_status(state: State<'_, VaultState>) -> R<Status> {
    let kf = keys::read_key_file(&state.dir)?;
    let open = state.conn.lock().map(|g| g.is_some()).unwrap_or(false);
    let pin = kf.as_ref().map(|k| k.pin).unwrap_or(false);
    Ok(Status {
        exists: kf.is_some() && state.db_path().exists(),
        locked: !open,
        pin_protected: pin,
        biometric_available: cfg!(mobile),
        biometric_enabled: kf.as_ref().map(|k| k.biometric).unwrap_or(false),
        pin_digits: kf.as_ref().filter(|k| k.pin && k.pin6).map(|_| 6),
        protection: protection_text(pin),
    })
}

/// New PINs are exactly 6 digits. Unlocking never checks this, so older 4–8 digit PINs keep working.
fn valid_pin(pin: &str) -> R<()> {
    if pin.len() != 6 || !pin.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Error::Invalid("PIN must be 6 digits".into()));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn vault_create(state: State<'_, VaultState>, pin: Option<String>) -> R<()> {
    if keys::read_key_file(&state.dir)?.is_some() && state.db_path().exists() {
        return Err(Error::Invalid("a vault already exists".into()));
    }
    let key = keys::random_key();
    let mut kf = KeyFile {
        version: 1,
        ..Default::default()
    };
    match pin.as_deref() {
        Some(p) => {
            valid_pin(p)?;
            let (salt, wrapped) = keys::wrap_with_pin(&key, p)?;
            kf.pin = true;
            kf.pin6 = true;
            kf.salt = Some(salt);
            kf.wrapped = Some(wrapped);
        }
        None => keys::device_store(&state.dir, DEVICE_KEY, &key)?,
    }
    let _ = std::fs::remove_file(state.db_path());
    let conn = db::open(&state.db_path(), &key)?;
    keys::write_key_file(&state.dir, &kf)?;
    state.opened(conn, key);
    Ok(())
}

#[tauri::command(async)]
pub fn vault_unlock(state: State<'_, VaultState>, pin: Option<String>) -> R<bool> {
    let kf = keys::read_key_file(&state.dir)?.ok_or_else(|| Error::Invalid("no vault".into()))?;
    let key = if kf.pin {
        match pin.as_deref() {
            Some(p) => match keys::unwrap_with_pin(&kf, p)? {
                Some(k) => k,
                None => return Ok(false),
            },
            None => return Ok(false),
        }
    } else {
        match keys::device_load(&state.dir, DEVICE_KEY)? {
            Some(k) => k,
            None => {
                return Err(Error::Crypto(
                    "device key missing — restore from a backup".into(),
                ))
            }
        }
    };
    let conn = db::open(&state.db_path(), &key)?;
    state.opened(conn, key);
    Ok(true)
}

/// Called by the webview only after tauri-plugin-biometric's authenticate() resolved.
#[tauri::command(async)]
pub fn vault_unlock_biometric(state: State<'_, VaultState>) -> R<bool> {
    let kf = keys::read_key_file(&state.dir)?.ok_or_else(|| Error::Invalid("no vault".into()))?;
    if !kf.biometric {
        return Ok(false);
    }
    match keys::device_load(&state.dir, BIO_KEY)? {
        Some(key) => {
            let conn = db::open(&state.db_path(), &key)?;
            state.opened(conn, key);
            Ok(true)
        }
        None => Ok(false),
    }
}

#[tauri::command(async)]
pub fn vault_lock(state: State<'_, VaultState>) -> R<()> {
    let kf = keys::read_key_file(&state.dir)?;
    if kf.map(|k| k.pin).unwrap_or(false) {
        // Dropping the connection closes the database; SQLCipher wipes its key from memory.
        state.closed();
    }
    Ok(())
}

#[tauri::command(async)]
pub fn vault_load(state: State<'_, VaultState>) -> R<Value> {
    state.with(|conn| {
        let mut ledger = Map::new();
        for kind in db::LOAD_ORDER {
            ledger.insert((*kind).to_owned(), Value::Array(db::load_kind(conn, kind)?));
        }
        let settings: Option<String> = conn
            .query_row("SELECT value FROM settings WHERE key = 'app'", [], |r| {
                r.get(0)
            })
            .ok();
        let settings = settings
            .map(|s| serde_json::from_str(&s))
            .transpose()?
            .unwrap_or(Value::Object(Map::new()));
        Ok(serde_json::json!({ "version": 1, "ledger": ledger, "settings": settings }))
    })
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Op {
    Put {
        kind: String,
        row: Map<String, Value>,
    },
    Del {
        kind: String,
        id: String,
    },
}

/// All ops in one SQL transaction: everything lands or nothing does.
#[tauri::command(async)]
pub fn vault_commit(state: State<'_, VaultState>, ops: Vec<Op>) -> R<()> {
    state.with(|conn| {
        let tx = conn.transaction()?;
        for op in &ops {
            match op {
                Op::Put { kind, row } => db::upsert(&tx, kind, row)?,
                Op::Del { kind, id } => db::delete(&tx, kind, id)?,
            }
        }
        tx.commit()?; // deferred foreign keys are verified here
        Ok(())
    })
}

#[tauri::command(async)]
pub fn vault_save_settings(state: State<'_, VaultState>, settings: Value) -> R<()> {
    state.with(|conn| {
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('app', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [serde_json::to_string(&settings)?],
        )?;
        Ok(())
    })
}

#[derive(Deserialize)]
pub struct Snapshot {
    ledger: Map<String, Value>,
    settings: Value,
}

#[tauri::command(async)]
pub fn vault_replace_all(state: State<'_, VaultState>, snapshot: Snapshot) -> R<()> {
    state.with(|conn| {
        let tx = conn.transaction()?;
        db::clear_all(&tx)?;
        for kind in db::LOAD_ORDER {
            if let Some(Value::Array(rows)) = snapshot.ledger.get(*kind) {
                for row in rows {
                    let obj = row.as_object().ok_or_else(|| Error::Invalid(format!("{kind}: row is not an object")))?;
                    db::upsert(&tx, kind, obj)?;
                }
            }
        }
        tx.execute(
            "INSERT INTO settings (key, value) VALUES ('app', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [serde_json::to_string(&snapshot.settings)?],
        )?;
        tx.commit()?;
        Ok(())
    })
}

/// Re-wrap the database key. The database itself doesn't need re-encrypting because
/// the key never changes; only how it is protected does.
#[tauri::command(async)]
pub fn vault_set_pin(
    state: State<'_, VaultState>,
    old_pin: Option<String>,
    new_pin: Option<String>,
) -> R<bool> {
    let kf = keys::read_key_file(&state.dir)?.ok_or_else(|| Error::Invalid("no vault".into()))?;
    let key = if kf.pin {
        match keys::unwrap_with_pin(&kf, old_pin.as_deref().unwrap_or(""))? {
            Some(k) => k,
            None => return Ok(false),
        }
    } else {
        keys::device_load(&state.dir, DEVICE_KEY)?
            .ok_or_else(|| Error::Crypto("device key missing".into()))?
    };
    // The database key never changes, so fingerprint unlock survives a PIN change;
    // it only goes when the PIN is removed (fingerprint needs a PIN behind it).
    let keep_bio = kf.biometric && new_pin.is_some();
    let mut next = KeyFile {
        version: 1,
        biometric: keep_bio,
        ..Default::default()
    };
    match new_pin.as_deref() {
        Some(p) => {
            valid_pin(p)?;
            let (salt, wrapped) = keys::wrap_with_pin(&key, p)?;
            next.pin = true;
            next.pin6 = true;
            next.salt = Some(salt);
            next.wrapped = Some(wrapped);
            keys::write_key_file(&state.dir, &next)?;
            keys::device_delete(&state.dir, DEVICE_KEY)?;
        }
        None => {
            keys::device_store(&state.dir, DEVICE_KEY, &key)?;
            keys::write_key_file(&state.dir, &next)?;
        }
    }
    if !keep_bio {
        keys::device_delete(&state.dir, BIO_KEY)?;
    }
    Ok(true)
}

#[tauri::command(async)]
pub fn vault_set_biometric(state: State<'_, VaultState>, enabled: bool) -> R<()> {
    let mut kf =
        keys::read_key_file(&state.dir)?.ok_or_else(|| Error::Invalid("no vault".into()))?;
    if enabled {
        if !kf.pin {
            return Err(Error::Invalid(
                "set a PIN before enabling fingerprint unlock".into(),
            ));
        }
        let guard = state.key.lock().unwrap();
        let key = guard.as_ref().ok_or(Error::Locked)?;
        keys::device_store(&state.dir, BIO_KEY, key)?;
        kf.biometric = true;
    } else {
        keys::device_delete(&state.dir, BIO_KEY)?;
        kf.biometric = false;
    }
    keys::write_key_file(&state.dir, &kf)
}

#[tauri::command(async)]
pub fn vault_wipe(state: State<'_, VaultState>) -> R<()> {
    state.closed();
    for f in ["pocket.db", "pocket.db-wal", "pocket.db-shm", "vault.json"] {
        let p = state.dir.join(f);
        if p.exists() {
            std::fs::remove_file(p)?;
        }
    }
    keys::device_delete(&state.dir, DEVICE_KEY)?;
    keys::device_delete(&state.dir, BIO_KEY)?;
    Ok(())
}

/// Writes a file the user picked in the native save dialog (exports and backups).
#[tauri::command(async)]
pub fn write_file(path: String, bytes: Vec<u8>) -> R<()> {
    let p = PathBuf::from(&path);
    if p.file_name().is_none() {
        return Err(Error::Invalid("invalid path".into()));
    }
    std::fs::write(p, bytes)?;
    Ok(())
}

/* ── CI smoke test hooks (inactive unless POCKET_SELFTEST is set) ─────────── */

#[tauri::command(async)]
pub fn selftest_enabled() -> bool {
    std::env::var("POCKET_SELFTEST").is_ok()
}

/// Appends a line to $POCKET_SELFTEST_OUT so the CI script can follow progress.
#[tauri::command(async)]
pub fn selftest_log(line: String) -> R<()> {
    if std::env::var("POCKET_SELFTEST").is_err() {
        return Ok(());
    }
    println!("[selftest] {line}");
    if let Ok(path) = std::env::var("POCKET_SELFTEST_OUT") {
        use std::io::Write;
        let mut f = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)?;
        writeln!(f, "{line}")?;
    }
    Ok(())
}
