use crate::core::storage::{Account, Store};
use anyhow::Result;
use rusqlite::Connection;
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Health {
    pub connected: bool,
    // Retained for existing clients: this is the latest changed snapshot.
    pub last_capture: Option<String>,
    pub last_successful_check: Option<String>,
    pub last_change_captured: Option<String>,
}

pub fn account_health(store: &Store, account: &Account) -> Result<Health> {
    let db = store.open_db(&account.id)?;
    store.verify(account, &db)?;
    let connected = store.account_dir(&account.id)?.join("google-client.json").exists();
    read_health(&db, connected)
}

fn read_health(db: &Connection, connected: bool) -> Result<Health> {
    // Imports and fixtures are archive observations, not successful Google checks.
    let last_successful_check = db.query_row(
        "SELECT ended_at FROM capture_runs WHERE result='success' AND trigger IN ('manual','due') AND ended_at IS NOT NULL ORDER BY julianday(ended_at) DESC LIMIT 1",
        [], |row| row.get(0),
    ).optional()?;
    let last_change_captured = db.query_row(
        "SELECT committed_at FROM captures ORDER BY sequence DESC LIMIT 1",
        [], |row| row.get::<_, String>(0),
    ).optional()?;
    Ok(Health {
        connected,
        last_capture: last_change_captured.clone(),
        last_successful_check,
        last_change_captured,
    })
}

use rusqlite::OptionalExtension;

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE capture_runs(trigger TEXT,result TEXT,ended_at TEXT); CREATE TABLE captures(sequence INTEGER,committed_at TEXT);").unwrap();
        db
    }

    #[test]
    fn successful_no_change_check_does_not_advance_last_changed_snapshot() {
        let db = db();
        db.execute_batch("INSERT INTO capture_runs VALUES ('manual','success','2026-11-10T10:00:00Z'),('due','success','2026-11-11T10:00:00Z'); INSERT INTO captures VALUES (1,'2026-11-10T10:00:00Z');").unwrap();
        let health = read_health(&db, true).unwrap();
        assert_eq!(health.last_successful_check.as_deref(), Some("2026-11-11T10:00:00Z"));
        assert_eq!(health.last_change_captured.as_deref(), Some("2026-11-10T10:00:00Z"));
        assert_eq!(health.last_capture, health.last_change_captured);
    }

    #[test]
    fn failures_imports_and_incomplete_runs_never_claim_a_successful_google_check() {
        let db = db();
        db.execute_batch("INSERT INTO capture_runs VALUES ('manual','success','2026-11-10T10:00:00Z'),('manual','failed','2026-11-11T10:00:00Z'),('due','running',NULL),('import','success','2026-11-12T10:00:00Z'),('fixture','success','2026-11-13T10:00:00Z'); INSERT INTO captures VALUES (1,'2026-11-12T10:00:00Z');").unwrap();
        let health = read_health(&db, false).unwrap();
        assert!(!health.connected);
        assert_eq!(health.last_successful_check.as_deref(), Some("2026-11-10T10:00:00Z"));
        assert_eq!(health.last_change_captured.as_deref(), Some("2026-11-12T10:00:00Z"));
    }

    #[test]
    fn no_history_and_import_only_archives_have_no_google_check() {
        let db = db();
        let health = read_health(&db, false).unwrap();
        assert!(health.last_successful_check.is_none());
        assert!(health.last_change_captured.is_none());
        db.execute_batch("INSERT INTO capture_runs VALUES ('import','success','2026-11-11T10:00:00Z'); INSERT INTO captures VALUES (1,'2026-11-11T10:00:00Z');").unwrap();
        assert!(read_health(&db, false).unwrap().last_successful_check.is_none());
    }
}
