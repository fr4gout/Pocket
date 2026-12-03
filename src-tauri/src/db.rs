//! SQLite (SQLCipher) schema, migrations and row mapping.
//!
//! Every table has typed columns and foreign keys. Foreign keys are DEFERRABLE INITIALLY
//! DEFERRED so a batch (for example "delete purchase + its refunds") is checked once, at
//! COMMIT, and the whole batch is rejected if it would leave a dangling reference.

use rusqlite::{params_from_iter, types::Value as Sql, Connection, Transaction};
use serde_json::{Map, Value};

use crate::keys::DbKey;
use crate::vault::Error;

/// Column kinds used to convert between JSON and SQL.
#[derive(Clone, Copy)]
enum Ty {
    Text,
    Int,
    Bool,
    Json,
}

struct Col {
    json: &'static str,
    sql: &'static str,
    ty: Ty,
    required: bool,
}

const fn c(json: &'static str, sql: &'static str, ty: Ty, required: bool) -> Col {
    Col {
        json,
        sql,
        ty,
        required,
    }
}

struct Table {
    kind: &'static str,
    name: &'static str,
    cols: &'static [Col],
}

use Ty::*;

static TABLES: &[Table] = &[
    Table {
        kind: "accounts",
        name: "accounts",
        cols: &[
            c("id", "id", Text, true),
            c("name", "name", Text, true),
            c("type", "type", Text, true),
            c("openingBalance", "opening_balance", Int, true),
            c("creditLimit", "credit_limit", Int, false),
            c("label", "label", Text, false),
            c("archived", "archived", Bool, true),
            c("createdAt", "created_at", Text, true),
            c("sort", "sort", Int, true),
        ],
    },
    Table {
        kind: "categories",
        name: "categories",
        cols: &[
            c("id", "id", Text, true),
            c("name", "name", Text, true),
            c("kind", "kind", Text, true),
            c("icon", "icon", Text, true),
            c("archived", "archived", Bool, true),
        ],
    },
    Table {
        kind: "bills",
        name: "bills",
        cols: &[
            c("id", "id", Text, true),
            c("name", "name", Text, true),
            c("kind", "kind", Text, true),
            c("amount", "amount", Int, true),
            c("accountId", "account_id", Text, true),
            c("categoryId", "category_id", Text, true),
            c("cadence", "cadence", Text, true),
            c("anchorDay", "anchor_day", Int, true),
            c("nextDue", "next_due", Text, true),
            c("autoPost", "auto_post", Bool, true),
            c("active", "active", Bool, true),
        ],
    },
    Table {
        kind: "debts",
        name: "debts",
        cols: &[
            c("id", "id", Text, true),
            c("name", "name", Text, true),
            c("lender", "lender", Text, false),
            c("principal", "principal", Int, true),
            c("monthlyPayment", "monthly_payment", Int, true),
            c("dueDay", "due_day", Int, true),
            c("active", "active", Bool, true),
            c("createdAt", "created_at", Text, true),
        ],
    },
    Table {
        kind: "transactions",
        name: "transactions",
        cols: &[
            c("id", "id", Text, true),
            c("type", "type", Text, true),
            c("amount", "amount", Int, true),
            c("accountId", "account_id", Text, false),
            c("toAccountId", "to_account_id", Text, false),
            c("categoryId", "category_id", Text, false),
            c("date", "date", Text, true),
            c("description", "description", Text, true),
            c("merchant", "merchant", Text, false),
            c("receipt", "receipt_json", Json, false),
            c("refundOf", "refund_of", Text, false),
            c("billId", "bill_id", Text, false),
            c("debtId", "debt_id", Text, false),
            c("createdAt", "created_at", Text, true),
            c("updatedAt", "updated_at", Text, true),
        ],
    },
    Table {
        kind: "budgets",
        name: "budgets",
        cols: &[
            c("id", "id", Text, true),
            c("categoryId", "category_id", Text, true),
            c("amount", "amount", Int, true),
        ],
    },
    Table {
        kind: "goals",
        name: "goals",
        cols: &[
            c("id", "id", Text, true),
            c("name", "name", Text, true),
            c("target", "target", Int, true),
            c("deadline", "deadline", Text, false),
            c("monthlyPlan", "monthly_plan", Int, false),
            c("createdAt", "created_at", Text, true),
            c("archived", "archived", Bool, true),
        ],
    },
    Table {
        kind: "goalEntries",
        name: "goal_entries",
        cols: &[
            c("id", "id", Text, true),
            c("goalId", "goal_id", Text, true),
            c("amount", "amount", Int, true),
            c("date", "date", Text, true),
            c("note", "note", Text, false),
        ],
    },
];

/// Ordered so parents load/insert before children.
pub const LOAD_ORDER: &[&str] = &[
    "accounts",
    "categories",
    "bills",
    "debts",
    "transactions",
    "budgets",
    "goals",
    "goalEntries",
];

const MIGRATIONS: &[&str] = &[
    // v1 — initial schema
    r#"
    CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('cash','bank','bkash','nagad','rocket','savings','credit')),
        opening_balance INTEGER NOT NULL,
        credit_limit INTEGER,
        label TEXT,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        sort INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('income','expense')),
        icon TEXT NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE bills (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('bill','subscription')),
        amount INTEGER NOT NULL CHECK (amount >= 0),
        account_id TEXT NOT NULL REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED,
        category_id TEXT NOT NULL REFERENCES categories(id) DEFERRABLE INITIALLY DEFERRED,
        cadence TEXT NOT NULL CHECK (cadence IN ('weekly','monthly','quarterly','yearly')),
        anchor_day INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
        next_due TEXT NOT NULL,
        auto_post INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE debts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        lender TEXT,
        principal INTEGER NOT NULL CHECK (principal >= 0),
        monthly_payment INTEGER NOT NULL CHECK (monthly_payment >= 0),
        due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
    );
    CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('income','expense','transfer','refund')),
        amount INTEGER NOT NULL CHECK (amount > 0),
        account_id TEXT NOT NULL REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED,
        to_account_id TEXT REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED,
        category_id TEXT REFERENCES categories(id) DEFERRABLE INITIALLY DEFERRED,
        date TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        merchant TEXT,
        receipt_json TEXT,
        refund_of TEXT REFERENCES transactions(id) DEFERRABLE INITIALLY DEFERRED,
        bill_id TEXT REFERENCES bills(id) DEFERRABLE INITIALLY DEFERRED,
        debt_id TEXT REFERENCES debts(id) DEFERRABLE INITIALLY DEFERRED,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (type <> 'transfer' OR (to_account_id IS NOT NULL AND to_account_id <> account_id))
    );
    CREATE INDEX tx_date ON transactions(date);
    CREATE INDEX tx_account ON transactions(account_id);
    CREATE INDEX tx_to_account ON transactions(to_account_id);
    CREATE INDEX tx_category ON transactions(category_id);
    CREATE INDEX tx_refund ON transactions(refund_of);
    CREATE TABLE budgets (
        id TEXT PRIMARY KEY,
        category_id TEXT NOT NULL UNIQUE REFERENCES categories(id) DEFERRABLE INITIALLY DEFERRED,
        amount INTEGER NOT NULL CHECK (amount >= 0)
    );
    CREATE TABLE goals (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        target INTEGER NOT NULL CHECK (target > 0),
        deadline TEXT,
        monthly_plan INTEGER,
        created_at TEXT NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE goal_entries (
        id TEXT PRIMARY KEY,
        goal_id TEXT NOT NULL REFERENCES goals(id) DEFERRABLE INITIALLY DEFERRED,
        amount INTEGER NOT NULL,
        date TEXT NOT NULL,
        note TEXT
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    "#,
    // v2 — income/expense may have no account ("not from a tracked account"): it counts in
    // the plan and reports but moves no balance. Transfers and refunds still need one.
    // SQLite can't drop NOT NULL in place, so rebuild the table (foreign keys paused by migrate()).
    r#"
    CREATE TABLE transactions_v2 (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('income','expense','transfer','refund')),
        amount INTEGER NOT NULL CHECK (amount > 0),
        account_id TEXT REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED,
        to_account_id TEXT REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED,
        category_id TEXT REFERENCES categories(id) DEFERRABLE INITIALLY DEFERRED,
        date TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        merchant TEXT,
        receipt_json TEXT,
        refund_of TEXT REFERENCES transactions(id) DEFERRABLE INITIALLY DEFERRED,
        bill_id TEXT REFERENCES bills(id) DEFERRABLE INITIALLY DEFERRED,
        debt_id TEXT REFERENCES debts(id) DEFERRABLE INITIALLY DEFERRED,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        CHECK (account_id IS NOT NULL OR type IN ('income','expense')),
        CHECK (type <> 'transfer' OR (to_account_id IS NOT NULL AND to_account_id <> account_id))
    );
    INSERT INTO transactions_v2 (id, type, amount, account_id, to_account_id, category_id, date, description, merchant, receipt_json, refund_of, bill_id, debt_id, created_at, updated_at)
        SELECT id, type, amount, account_id, to_account_id, category_id, date, description, merchant, receipt_json, refund_of, bill_id, debt_id, created_at, updated_at FROM transactions;
    DROP TABLE transactions;
    ALTER TABLE transactions_v2 RENAME TO transactions;
    CREATE INDEX tx_date ON transactions(date);
    CREATE INDEX tx_account ON transactions(account_id);
    CREATE INDEX tx_to_account ON transactions(to_account_id);
    CREATE INDEX tx_category ON transactions(category_id);
    CREATE INDEX tx_refund ON transactions(refund_of);
    "#,
];

pub fn open(path: &std::path::Path, key: &DbKey) -> Result<Connection, Error> {
    let conn = Connection::open(path)?;
    // Raw 256-bit key — no KDF needed since the key is already random.
    let hex_key = zeroize::Zeroizing::new(format!("x'{}'", hex::encode(&key[..])));
    conn.pragma_update(None, "key", hex_key.as_str())?;
    conn.pragma_update(None, "cipher_memory_security", "ON")?;
    // Fails with "file is not a database" if the key is wrong.
    conn.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(()))?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "secure_delete", "ON")?;
    migrate(&conn)?;
    Ok(conn)
}

fn migrate(conn: &Connection) -> Result<(), Error> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version as usize >= MIGRATIONS.len() {
        return Ok(());
    }
    // SQLite's table-rebuild procedure: foreign keys off (only possible outside a transaction),
    // rebuild inside a transaction, verify every reference, then switch them back on.
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    let run = || -> Result<(), Error> {
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(version as usize) {
            let tx = conn.unchecked_transaction()?;
            tx.execute_batch(sql)?;
            let broken: i64 = tx.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |r| r.get(0))?;
            if broken > 0 {
                return Err(Error::Invalid(format!("migration {} broke {broken} references", i + 1)));
            }
            tx.pragma_update(None, "user_version", (i + 1) as i64)?;
            tx.commit()?;
        }
        Ok(())
    };
    let res = run();
    conn.pragma_update(None, "foreign_keys", "ON")?;
    res
}

fn table(kind: &str) -> Result<&'static Table, Error> {
    TABLES
        .iter()
        .find(|t| t.kind == kind)
        .ok_or_else(|| Error::Invalid(format!("unknown kind {kind}")))
}

fn to_sql(col: &Col, v: Option<&Value>) -> Result<Sql, Error> {
    let missing = || Error::Invalid(format!("missing field {}", col.json));
    match v {
        None | Some(Value::Null) => {
            if col.required {
                Err(missing())
            } else {
                Ok(Sql::Null)
            }
        }
        Some(v) => Ok(match col.ty {
            Text => Sql::Text(
                v.as_str()
                    .ok_or_else(|| Error::Invalid(format!("{} must be text", col.json)))?
                    .to_owned(),
            ),
            Int => {
                let n = v
                    .as_i64()
                    .ok_or_else(|| Error::Invalid(format!("{} must be an integer", col.json)))?;
                Sql::Integer(n)
            }
            Bool => Sql::Integer(
                v.as_bool()
                    .ok_or_else(|| Error::Invalid(format!("{} must be true/false", col.json)))?
                    as i64,
            ),
            Json => Sql::Text(serde_json::to_string(v)?),
        }),
    }
}

pub fn upsert(tx: &Transaction, kind: &str, row: &Map<String, Value>) -> Result<(), Error> {
    let t = table(kind)?;
    let mut names = Vec::with_capacity(t.cols.len());
    let mut vals = Vec::with_capacity(t.cols.len());
    for col in t.cols {
        names.push(col.sql);
        vals.push(to_sql(col, row.get(col.json))?);
    }
    let placeholders = (1..=names.len())
        .map(|i| format!("?{i}"))
        .collect::<Vec<_>>()
        .join(",");
    let updates = names
        .iter()
        .skip(1)
        .map(|n| format!("{n}=excluded.{n}"))
        .collect::<Vec<_>>()
        .join(",");
    let sql = format!(
        "INSERT INTO {} ({}) VALUES ({}) ON CONFLICT(id) DO UPDATE SET {}",
        t.name,
        names.join(","),
        placeholders,
        updates
    );
    tx.execute(&sql, params_from_iter(vals))?;
    Ok(())
}

pub fn delete(tx: &Transaction, kind: &str, id: &str) -> Result<(), Error> {
    let t = table(kind)?;
    tx.execute(&format!("DELETE FROM {} WHERE id = ?1", t.name), [id])?;
    Ok(())
}

pub fn load_kind(conn: &Connection, kind: &str) -> Result<Vec<Value>, Error> {
    let t = table(kind)?;
    let cols = t.cols.iter().map(|c| c.sql).collect::<Vec<_>>().join(",");
    let mut stmt = conn.prepare(&format!("SELECT {} FROM {} ORDER BY rowid", cols, t.name))?;
    let rows = stmt.query_map([], |r| {
        let mut m = Map::new();
        for (i, col) in t.cols.iter().enumerate() {
            let v: Sql = r.get(i)?;
            let j = match (v, col.ty) {
                (Sql::Null, _) => continue,
                (Sql::Integer(n), Bool) => Value::Bool(n != 0),
                (Sql::Integer(n), _) => Value::from(n),
                (Sql::Text(s), Json) => serde_json::from_str(&s).unwrap_or(Value::Null),
                (Sql::Text(s), _) => Value::String(s),
                (Sql::Real(f), _) => Value::from(f),
                (Sql::Blob(_), _) => continue,
            };
            m.insert(col.json.to_owned(), j);
        }
        Ok(Value::Object(m))
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn clear_all(tx: &Transaction) -> Result<(), Error> {
    for kind in LOAD_ORDER.iter().rev() {
        let t = table(kind)?;
        tx.execute(&format!("DELETE FROM {}", t.name), [])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn obj(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    fn setup() -> (tempdir::Dir, Connection) {
        let dir = tempdir::Dir::new();
        let key = crate::keys::random_key();
        let conn = open(&dir.0.join("t.db"), &key).unwrap();
        (dir, conn)
    }

    mod tempdir {
        pub struct Dir(pub std::path::PathBuf);
        impl Dir {
            pub fn new() -> Self {
                let p = std::env::temp_dir().join(format!("pocket-test-{}", rand::random::<u64>()));
                std::fs::create_dir_all(&p).unwrap();
                Dir(p)
            }
        }
        impl Drop for Dir {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
    }

    fn seed(conn: &mut Connection) {
        let tx = conn.transaction().unwrap();
        upsert(&tx, "accounts", &obj(json!({"id":"a1","name":"Cash","type":"cash","openingBalance":0,"archived":false,"createdAt":"x","sort":0}))).unwrap();
        upsert(
            &tx,
            "categories",
            &obj(json!({"id":"c1","name":"Food","kind":"expense","icon":"food","archived":false})),
        )
        .unwrap();
        tx.commit().unwrap();
    }

    #[test]
    fn migrates_and_round_trips() {
        let (_d, mut conn) = setup();
        seed(&mut conn);
        let tx = conn.transaction().unwrap();
        upsert(&tx, "transactions", &obj(json!({"id":"t1","type":"expense","amount":150050,"accountId":"a1","categoryId":"c1","date":"2026-07-01","description":"Lunch","receipt":{"name":"r.jpg","mime":"image/jpeg","dataUrl":"data:x"},"createdAt":"x","updatedAt":"x"}))).unwrap();
        tx.commit().unwrap();
        let rows = load_kind(&conn, "transactions").unwrap();
        assert_eq!(rows[0]["amount"], json!(150050));
        assert_eq!(rows[0]["receipt"]["name"], json!("r.jpg"));
        assert!(rows[0].get("toAccountId").is_none());
        let accs = load_kind(&conn, "accounts").unwrap();
        assert_eq!(accs[0]["archived"], json!(false));
    }

    #[test]
    fn foreign_keys_reject_dangling_references_atomically() {
        let (_d, mut conn) = setup();
        seed(&mut conn);
        let tx = conn.transaction().unwrap();
        upsert(&tx, "transactions", &obj(json!({"id":"t1","type":"expense","amount":100,"accountId":"missing","date":"2026-07-01","description":"","createdAt":"x","updatedAt":"x"}))).unwrap();
        assert!(
            tx.commit().is_err(),
            "commit must fail on a missing account"
        );
        assert!(load_kind(&conn, "transactions").unwrap().is_empty());
    }

    #[test]
    fn deferred_keys_allow_deleting_purchase_with_refunds_in_one_batch() {
        let (_d, mut conn) = setup();
        seed(&mut conn);
        let tx = conn.transaction().unwrap();
        upsert(&tx, "transactions", &obj(json!({"id":"p","type":"expense","amount":1000,"accountId":"a1","date":"2026-07-01","description":"","createdAt":"x","updatedAt":"x"}))).unwrap();
        upsert(&tx, "transactions", &obj(json!({"id":"r","type":"refund","amount":400,"accountId":"a1","refundOf":"p","date":"2026-07-02","description":"","createdAt":"x","updatedAt":"x"}))).unwrap();
        tx.commit().unwrap();
        let tx = conn.transaction().unwrap();
        delete(&tx, "transactions", "p").unwrap();
        delete(&tx, "transactions", "r").unwrap();
        tx.commit().unwrap();
        assert!(load_kind(&conn, "transactions").unwrap().is_empty());
    }

    #[test]
    fn rejects_invalid_values() {
        let (_d, mut conn) = setup();
        seed(&mut conn);
        let tx = conn.transaction().unwrap();
        // Transfer to the same account violates the CHECK constraint.
        let r = upsert(
            &tx,
            "transactions",
            &obj(
                json!({"id":"t","type":"transfer","amount":5,"accountId":"a1","toAccountId":"a1","date":"2026-07-01","description":"","createdAt":"x","updatedAt":"x"}),
            ),
        );
        assert!(r.is_err());
        // Non-integer money is rejected before reaching SQL.
        let r = upsert(
            &tx,
            "transactions",
            &obj(
                json!({"id":"t2","type":"expense","amount":1.5,"accountId":"a1","date":"2026-07-01","description":"","createdAt":"x","updatedAt":"x"}),
            ),
        );
        assert!(r.is_err());
        // Unknown kinds can't be used to reach other tables.
        assert!(upsert(&tx, "settings", &Map::new()).is_err());
    }

    #[test]
    fn v2_keeps_existing_data_and_allows_income_or_expense_without_account() {
        let dir = tempdir::Dir::new();
        let p = dir.0.join("t.db");
        let key = crate::keys::random_key();
        {
            // A database as version 1.1 left it.
            let conn = Connection::open(&p).unwrap();
            let hex_key = format!("x'{}'", hex::encode(&key[..]));
            conn.pragma_update(None, "key", hex_key.as_str()).unwrap();
            conn.execute_batch(MIGRATIONS[0]).unwrap();
            conn.pragma_update(None, "user_version", 1).unwrap();
            conn.execute_batch(
                "INSERT INTO accounts VALUES ('a1','Cash','cash',0,NULL,NULL,0,'x',0);
                 INSERT INTO transactions (id,type,amount,account_id,date,created_at,updated_at) VALUES ('p','expense',1000,'a1','2026-07-01','x','x');
                 INSERT INTO transactions (id,type,amount,account_id,refund_of,date,created_at,updated_at) VALUES ('r','refund',400,'a1','p','2026-07-02','x','x');",
            )
            .unwrap();
        }
        let mut conn = open(&p, &key).unwrap();
        let v: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v as usize, MIGRATIONS.len());
        let rows = load_kind(&conn, "transactions").unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().any(|r| r["refundOf"] == json!("p")));

        let tx = conn.transaction().unwrap();
        upsert(&tx, "transactions", &obj(json!({"id":"n","type":"expense","amount":50,"date":"2026-07-03","description":"","createdAt":"x","updatedAt":"x"}))).unwrap();
        tx.commit().unwrap();
        assert!(load_kind(&conn, "transactions").unwrap().iter().any(|r| r["id"] == json!("n") && r.get("accountId").is_none()));

        // Transfers and refunds still need an account.
        let tx = conn.transaction().unwrap();
        assert!(upsert(&tx, "transactions", &obj(json!({"id":"x","type":"refund","amount":5,"refundOf":"p","date":"2026-07-03","description":"","createdAt":"x","updatedAt":"x"}))).is_err());
        // Foreign keys are back on: deleting the purchase alone breaks the refund link.
        delete(&tx, "transactions", "p").unwrap();
        assert!(tx.commit().is_err());
    }

    #[test]
    fn wrong_key_cannot_open_database() {
        let dir = tempdir::Dir::new();
        let p = dir.0.join("t.db");
        let k1 = crate::keys::random_key();
        drop(open(&p, &k1).unwrap());
        let k2 = crate::keys::random_key();
        assert!(open(&p, &k2).is_err());
    }
}
