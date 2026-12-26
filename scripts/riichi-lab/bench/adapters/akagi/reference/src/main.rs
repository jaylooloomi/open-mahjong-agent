//! 對照用，不參賽：同樣的事件交給原版 Akagi 的 BotRunner（NativeBot::react，預設設定，雲端推論關閉），
//! 遇到 request_action 就原樣印出它的回答與它顯示給使用者的前幾名。不啟動視窗、代理或瀏覽器。
use std::io::{BufRead, Write};
use std::sync::Arc;

use akagi::bot::native::{build, NATIVE_4P};
use akagi::bot::{BotRunner, ServerMessages};
use akagi::config::AppConfig;
use akagi::event_bus::notify_bus;
use akagi::schema::MjaiEvent;
use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use tokio::sync::RwLock;

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let config = AppConfig::default();
    ensure!(config.bot.active_4p == NATIVE_4P, "預設的四人打法不是內建打法");
    ensure!(!config.bot.api.is_active(), "預設設定竟然會連雲端");
    let config = Arc::new(RwLock::new(config));
    let mut bot: Option<Box<dyn BotRunner>> = None;
    let mut pending: Vec<MjaiEvent> = Vec::new();
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines() {
        let line = line?;
        let v: Value = serde_json::from_str(&line)?;
        if v["type"] == "request_action" {
            let reply = bot.as_mut().context("還沒開始")?.react(&pending).await?;
            pending.clear();
            writeln!(out, "{}", json!({ "seq": v["seq"], "action": reply.action, "meta": reply.meta }))?;
            out.flush()?;
            continue;
        }
        if v["type"] == "start_game" {
            let seat = v["id"].as_u64().context("沒有座位")? as u8;
            let notify = notify_bus();
            bot = Some(build(seat, 4, config.clone(), notify.clone(), ServerMessages::new(notify)).await?);
            pending.clear();
        }
        pending.push(serde_json::from_value(v)?);
    }
    Ok(())
}
