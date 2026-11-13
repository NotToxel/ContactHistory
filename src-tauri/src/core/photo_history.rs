//! A local-only photo timeline. URLs identify observations; hashes identify images.
use crate::core::storage::{Account, Store};
use anyhow::{bail, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{ImageFormat, ImageReader};
use rusqlite::params;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{collections::HashMap, fs, io::Cursor};

#[derive(Clone, Serialize)]
pub struct PhotoHistoryEntry {
    pub id: String,
    pub first_sequence: i64,
    pub last_sequence: i64,
    pub first_seen: String,
    pub last_seen: String,
    pub observations: usize,
    pub source_url: String,
    pub source_kind: String,
    pub status: String,
    pub sha256: Option<String>,
    pub thumbnail_data_url: Option<String>,
}

fn thumbnail(store: &Store, account: &Account, hash: &str, mime: &str) -> Option<String> {
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let ext = match mime {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        _ => return None,
    };
    let path = store
        .account_dir(&account.id)
        .ok()?
        .join("media")
        .join(format!("{hash}.{ext}"));
    if fs::metadata(&path).ok()?.len() > 20 * 1024 * 1024 {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    if format!("{:x}", Sha256::digest(&bytes)) != hash {
        return None;
    }
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(160 * 1024 * 1024);
    reader.limits(limits);
    let photo = reader.decode().ok()?.thumbnail(144, 144);
    let mut output = Cursor::new(Vec::new());
    photo.write_to(&mut output, ImageFormat::Png).ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(output.into_inner())
    ))
}

pub fn for_contact(
    store: &Store,
    account: &Account,
    resource: &str,
) -> Result<Vec<PhotoHistoryEntry>> {
    if resource.is_empty() || resource.len() > 256 {
        bail!("invalid contact photo history query");
    }
    let db = store.open_db(&account.id)?;
    store.verify(account, &db)?;
    let mut stmt=db.prepare(
        "SELECT c.sequence,c.committed_at,ro.payload,o.source_url,o.status,COALESCE(o.sha256,j.sha256),m.mime \
         FROM captures c JOIN capture_contacts cc ON cc.capture_sequence=c.sequence \
         JOIN contact_identities i ON i.id=cc.contact_id \
         JOIN contact_revisions r ON r.id=cc.revision_id \
         LEFT JOIN raw_observations ro ON ro.run_id=c.run_id AND ro.resource_name=i.resource_name \
         LEFT JOIN observation_media o ON o.run_id=c.run_id AND o.resource_name=i.resource_name \
         LEFT JOIN media_jobs j ON j.run_id=c.run_id AND j.resource_name=i.resource_name AND j.source_url=o.source_url AND j.status='available' \
         LEFT JOIN media_objects m ON m.sha256=COALESCE(o.sha256,j.sha256) \
         WHERE i.resource_name=?1 ORDER BY c.sequence,o.source_url")?;
    let rows = stmt.query_map(params![resource], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, Option<String>>(3)?,
            r.get::<_, Option<String>>(4)?,
            r.get::<_, Option<String>>(5)?,
            r.get::<_, Option<String>>(6)?,
        ))
    })?;
    let mut entries: Vec<PhotoHistoryEntry> = Vec::new();
    let mut previous: HashMap<String, usize> = HashMap::new();
    let mut current: HashMap<String, usize> = HashMap::new();
    let mut sequence = None;
    let mut thumbs: HashMap<String, Option<String>> = HashMap::new();
    for row in rows {
        let (seq, date, payload, url, status, hash, mime) = row?;
        if sequence != Some(seq) {
            previous = std::mem::take(&mut current);
            sequence = Some(seq);
        }
        let payload: Value = payload
            .as_deref()
            .and_then(|p| serde_json::from_str(p).ok())
            .unwrap_or(Value::Null);
        let photo = payload
            .get("photos")
            .and_then(Value::as_array)
            .and_then(|photos| {
                photos
                    .iter()
                    .find(|p| p.get("url").and_then(Value::as_str) == url.as_deref())
            });
        let generated = status.as_deref() == Some("generated")
            || photo
                .and_then(|p| p.get("default"))
                .and_then(Value::as_bool)
                == Some(true);
        let kind = if url.is_none() {
            "none"
        } else {
            match photo
                .and_then(|p| {
                    p.pointer("/metadata/source/type")
                        .or_else(|| p.pointer("/source/type"))
                })
                .and_then(Value::as_str)
            {
                Some("CONTACT") => "contact",
                Some("PROFILE" | "DOMAIN_PROFILE") => "profile",
                _ => "other",
            }
        };
        let thumb = if generated {
            None
        } else {
            hash.as_ref().and_then(|h| {
                thumbs
                    .entry(h.clone())
                    .or_insert_with(|| {
                        mime.as_deref()
                            .and_then(|m| thumbnail(store, account, h, m))
                    })
                    .clone()
            })
        };
        let state = if generated {
            "generated"
        } else if url.is_none() {
            "none"
        } else if thumb.is_some() {
            "available"
        } else {
            "unavailable"
        };
        let identity = hash
            .as_deref()
            .unwrap_or_else(|| url.as_deref().unwrap_or("none"));
        let key = format!("{kind}:{state}:{identity}");
        // Identical bytes from URL churn collapse. Returning images after a gap get a new span.
        if current.contains_key(&key) {
            continue;
        }
        if let Some(index) = previous.get(&key).copied() {
            entries[index].last_sequence = seq;
            entries[index].last_seen = date;
            entries[index].observations += 1;
            current.insert(key, index);
        } else {
            let index = entries.len();
            entries.push(PhotoHistoryEntry {
                id: format!("{seq}:{index}"),
                first_sequence: seq,
                last_sequence: seq,
                first_seen: date.clone(),
                last_seen: date,
                observations: 1,
                source_url: url.unwrap_or_default(),
                source_kind: kind.into(),
                status: state.into(),
                sha256: hash,
                thumbnail_data_url: thumb,
            });
            current.insert(key, index);
        }
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::{
        capture::{publish, Scan},
        media::MediaObservation,
    };
    use serde_json::json;

    fn capture(store: &Store, account: &Account, url: &str, bytes: Option<&[u8]>, default: bool) {
        let digest = bytes.map(|b| format!("{:x}", Sha256::digest(b)));
        if let (Some(b), Some(h)) = (bytes, &digest) {
            fs::write(
                store
                    .account_dir(&account.id)
                    .unwrap()
                    .join("media")
                    .join(format!("{h}.png")),
                b,
            )
            .unwrap();
        }
        let scan = Scan {
            contacts: vec![
                json!({"resourceName":"people/photo","names":[{"displayName":"Photo fixture"}],"photos":[{"url":url,"default":default,"metadata":{"source":{"type":"CONTACT"}}}]}),
            ],
            groups: vec![],
            next_sync_token: None,
            full_sync_at: None,
            media: vec![MediaObservation {
                resource_name: "people/photo".into(),
                source_url: url.into(),
                status: if default {
                    "generated"
                } else if bytes.is_some() {
                    "available"
                } else {
                    "failed"
                }
                .into(),
                sha256: digest,
                mime: bytes.map(|_| "image/png".into()),
                byte_length: bytes.map(|b| b.len() as i64),
                retrieved_at: bytes.map(|_| "2026-11-01T00:00:00Z".into()),
            }],
        };
        publish(store, account, scan, "fixture").unwrap();
    }
    fn png(color: u8) -> Vec<u8> {
        let image = image::RgbImage::from_pixel(4, 4, image::Rgb([color, 0, 0]));
        let mut out = Cursor::new(Vec::new());
        image.write_to(&mut out, ImageFormat::Png).unwrap();
        out.into_inner()
    }
    #[test]
    fn photo_history_collapses_url_churn_but_preserves_returning_images_and_gaps() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store.add_account("photos", "photo@example.test").unwrap();
        let a = png(10);
        let b = png(20);
        capture(&store, &account, "https://photo.test/a", Some(&a), false);
        capture(
            &store,
            &account,
            "https://photo.test/a-churn",
            Some(&a),
            false,
        );
        capture(&store, &account, "https://photo.test/b", Some(&b), false);
        capture(&store, &account, "https://photo.test/a", Some(&a), false);
        capture(&store, &account, "https://photo.test/missing", None, false);
        capture(&store, &account, "https://photo.test/default", None, true);
        let entries = for_contact(&store, &account, "people/photo").unwrap();
        assert_eq!(entries.len(), 5);
        assert_eq!(entries[0].observations, 2);
        assert_eq!(entries[0].last_sequence, 2);
        assert_eq!(entries[0].sha256, entries[2].sha256);
        assert_ne!(entries[0].id, entries[2].id);
        assert!(entries[0]
            .thumbnail_data_url
            .as_ref()
            .unwrap()
            .starts_with("data:image/png;base64,"));
        assert_eq!(entries[3].status, "unavailable");
        assert_eq!(entries[4].status, "generated");
        assert!(for_contact(&store, &account, "people/missing")
            .unwrap()
            .is_empty());
        let other = store
            .add_account("other-photos", "other@example.test")
            .unwrap();
        assert!(for_contact(&store, &other, "people/photo")
            .unwrap()
            .is_empty());
        fs::write(
            store
                .account_dir(&account.id)
                .unwrap()
                .join("media")
                .join(format!("{}.png", entries[0].sha256.as_ref().unwrap())),
            b"corrupt",
        )
        .unwrap();
        assert_eq!(
            for_contact(&store, &account, "people/photo").unwrap()[0].status,
            "unavailable"
        );
    }
}
