use crate::core::{
    capture, google, health,
    storage::{Account, Store},
};
use anyhow::Result;
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
#[cfg(windows)]
use std::process::Command;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
fn scheduler_command() -> Command {
    // schtasks is a console program. Prevent a console window from flashing
    // when the desktop app checks or changes the schedule.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut command = Command::new("schtasks.exe");
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

#[derive(Serialize)]
pub struct DueStatus {
    pub due: bool,
    pub next_due_at: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScheduleConfig {
    pub enabled: bool,
    pub interval_days: u32,
    pub time_of_day: String,
    pub run_at_logon: bool,
    pub run_daily: bool,
    #[serde(default)]
    pub is_installed: bool,
}

impl Default for ScheduleConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            interval_days: 7,
            time_of_day: "09:00".to_string(),
            run_at_logon: true,
            run_daily: true,
            is_installed: false,
        }
    }
}

pub fn load_config(store: &Store) -> ScheduleConfig {
    let mut config = read_config(store);
    config.is_installed = installed();
    config
}

fn read_config(store: &Store) -> ScheduleConfig {
    let path = store.root.join("schedule-config.json");
    std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

pub fn save_config(store: &Store, config: &ScheduleConfig) -> Result<()> {
    let path = store.root.join("schedule-config.json");
    let json = serde_json::to_vec_pretty(config)?;
    std::fs::write(path, json)?;
    Ok(())
}

pub fn status(store: &Store, account: &Account) -> Result<DueStatus> {
    let last = health::account_health(store, account)?.last_successful_check;
    let config = read_config(store);
    let interval = if config.interval_days > 0 {
        config.interval_days as i64
    } else {
        7
    };
    let next = last
        .map(|value| {
            DateTime::parse_from_rfc3339(&value)
                .map(|time| time.with_timezone(&Utc) + Duration::days(interval))
        })
        .transpose()?;
    Ok(DueStatus {
        due: next.is_none_or(|time| Utc::now() >= time),
        next_due_at: next.map(|time| time.to_rfc3339()),
    })
}

pub fn capture_due(store: &Store, account: &Account) -> Result<Option<capture::Capture>> {
    if !status(store, account)?.due {
        return Ok(None);
    }
    if !store
        .account_dir(&account.id)?
        .join("google-client.json")
        .exists()
    {
        return Ok(None);
    }
    // A second process can publish after the first due check. The lock serializes the
    // scan and this recheck avoids an unnecessary second full observation.
    let result = capture::capture_with(store, account, "due", |_| {
        if !status(store, account)?.due {
            return Err(anyhow::anyhow!("capture is no longer due"));
        }
        google::observe(store, account)
    });
    match result {
        Err(error) if error.to_string() == "capture is no longer due" => Ok(None),
        other => other.map(|outcome| Some(outcome.capture)),
    }
}

#[cfg(windows)]
const TASK_DAILY: &str = "ContactHistory Capture Daily";
#[cfg(windows)]
const TASK_LOGON: &str = "ContactHistory Capture Logon";

#[cfg(windows)]
fn task_run() -> Result<String> {
    let exe = std::env::current_exe()?;
    Ok(format!("\"{}\" capture --due", exe.display()))
}

#[cfg(windows)]
fn create_daily_task(time: &str) -> Result<()> {
    let run = task_run()?;
    let output = scheduler_command()
        .args(["/create", "/tn", TASK_DAILY, "/tr", &run, "/sc", "daily", "/it", "/f", "/st", time])
        .output()?;
    check_registration(output)
}

#[cfg(windows)]
fn create_logon_task() -> Result<()> {
    // schtasks /sc onlogon registers a trigger for any user and can require
    // elevation. Scope both the trigger and the interactive principal to this user.
    let mut command = Command::new("powershell.exe");
    command.creation_flags(0x0800_0000);
    let output = command
        .env("CONTACT_HISTORY_TASK_EXE", std::env::current_exe()?)
        .env("CONTACT_HISTORY_TASK_NAME", TASK_LOGON)
        .args(["-NoProfile", "-NonInteractive", "-Command", r#"
            $ErrorActionPreference = 'Stop'
            $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
            $action = New-ScheduledTaskAction -Execute $env:CONTACT_HISTORY_TASK_EXE -Argument 'capture --due'
            $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
            $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
            Register-ScheduledTask -TaskName $env:CONTACT_HISTORY_TASK_NAME -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
        "#])
        .output()?;
    check_registration(output)
}

#[cfg(windows)]
fn check_registration(output: std::process::Output) -> Result<()> {
    if !output.status.success() {
        anyhow::bail!(
            "Task Scheduler registration failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
    Ok(())
}

pub fn apply_schedule(store: &Store, config: &ScheduleConfig) -> Result<()> {
    save_config(store, config)?;
    #[cfg(windows)]
    {
        if !config.enabled {
            let _ = uninstall();
            return Ok(());
        }
        if cfg!(debug_assertions) {
            // In debug mode, don't fail, as task scheduler needs installed release path.
            return Ok(());
        }
        let _ = uninstall();

        if config.run_daily {
            let time = if config.time_of_day.trim().is_empty() {
                "09:00"
            } else {
                config.time_of_day.trim()
            };
            create_daily_task(time)?;
        }
        if config.run_at_logon {
            create_logon_task()?;
        }
    }
    Ok(())
}

#[cfg(windows)]
#[allow(dead_code)]
pub fn install() -> Result<()> {
    if cfg!(debug_assertions) {
        anyhow::bail!("Install the release app before enabling background capture");
    }
    let config = ScheduleConfig {
        enabled: true,
        ..Default::default()
    };
    if config.run_daily {
        create_daily_task(&config.time_of_day)?;
    }
    if config.run_at_logon {
        create_logon_task()?;
    }
    Ok(())
}

#[cfg(windows)]
pub fn uninstall() -> Result<()> {
    for name in [TASK_DAILY, TASK_LOGON] {
        let output = scheduler_command()
            .args(["/delete", "/tn", name, "/f"])
            .output()?;
        if !output.status.success() && task_exists(name) {
            anyhow::bail!("Could not delete scheduled task {name}");
        }
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn uninstall() -> Result<()> {
    Ok(())
}

#[cfg(windows)]
fn task_exists(name: &str) -> bool {
    scheduler_command()
        .args(["/query", "/tn", name])
        .output()
        .is_ok_and(|o| o.status.success())
}

#[cfg(windows)]
pub fn installed() -> bool {
    task_exists(TASK_DAILY) || task_exists(TASK_LOGON)
}

#[cfg(not(windows))]
pub fn installed() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_successful_google_checks_reset_the_capture_interval() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().to_path_buf()).unwrap();
        let account = store.add_account("scheduled-test", "schedule@example.test").unwrap();
        let db = store.open_db(&account.id).unwrap();
        let now = Utc::now();
        let old = (now - Duration::days(8)).to_rfc3339();
        let recent = (now - Duration::days(1)).to_rfc3339();
        let record = |id: &str, trigger: &str, result: &str, time: &str| {
            db.execute(
                "INSERT INTO capture_runs(id,trigger,started_at,ended_at,result,coverage)
                 VALUES(?1,?2,?4,?4,?3,'test')",
                rusqlite::params![id, trigger, result, time],
            ).unwrap();
        };

        assert!(status(&store, &account).unwrap().due);
        record("old-check", "manual", "success", &old);
        record("failed-check", "due", "failed", &recent);
        record("imported-data", "import", "success", &recent);
        assert!(status(&store, &account).unwrap().due);

        // A successful check can complete without inserting a changed snapshot.
        record("unchanged-check", "due", "success", &recent);
        let due = status(&store, &account).unwrap();
        assert!(!due.due);
        assert_eq!(due.next_due_at, Some((now + Duration::days(6)).to_rfc3339()));
    }
}
