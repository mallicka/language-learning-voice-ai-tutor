use crate::{models::local, Result, Studio};
use serde_json::{json, Value};
use std::{fs::OpenOptions, io::Write, time::Duration};
use tauri::{ipc::Channel, Manager, WebviewWindow};

fn main_only(window: &WebviewWindow) -> Result<()> {
    if window.label() != "main" {
        return Err("Open Practice in the main window.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn tutor_turn(
    window: WebviewWindow,
    request: Value,
    events: Channel<Value>,
) -> Result<()> {
    main_only(&window)?;
    let studio = window.state::<Studio>();
    let engine = studio.side.get()?;
    let mut response = studio
        .client
        .post(format!("{}/tutor/turn", engine.url))
        .timeout(Duration::from_secs(600))
        .bearer_auth(engine.token)
        .json(&request)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let body = response.json::<Value>().await.unwrap_or_default();
        return Err(body["detail"]
            .as_str()
            .unwrap_or("Check the tutor settings and try again.")
            .into());
    }
    // A network chunk can split a UTF-8 code point or contain several events.
    let mut pending = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        pending.extend_from_slice(&chunk);
        if pending.len() > 16 * 1024 * 1024 {
            return Err("Audio frame too large".into());
        }
        while let Some(n) = pending.iter().position(|&b| b == b'\n') {
            let event = serde_json::from_slice(&pending[..n]).map_err(|e| e.to_string())?;
            events.send(event).map_err(|e| e.to_string())?;
            pending.drain(..=n);
        }
    }
    if !pending.is_empty() {
        return Err("The tutor stream ended early.".into());
    }
    events
        .send(json!({"type":"done"}))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn tutor_control(window: WebviewWindow, id: String, action: String) -> Result<()> {
    main_only(&window)?;
    let path = match action.as_str() {
        "release" => "/tutor/release",
        "finish" | "cancel" => "/tutor/control",
        _ => return Err("Unknown tutor action".into()),
    };
    local(
        window.app_handle(),
        path,
        Some(json!({"id":id, "action":action})),
    )
    .await?;
    Ok(())
}

#[tauri::command]
pub fn export_deck(window: WebviewWindow, cards: Vec<Value>) -> Result<String> {
    main_only(&window)?;
    let path = dirs::download_dir()
        .ok_or("Downloads folder unavailable")?
        .join(format!(
            "Lingua-deck-{}.json",
            uuid::Uuid::new_v4().simple()
        ));
    let content = serde_json::to_vec_pretty(&cards).map_err(|e| e.to_string())?;
    OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&path)
        .and_then(|mut file| file.write_all(&content))
        .map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}
