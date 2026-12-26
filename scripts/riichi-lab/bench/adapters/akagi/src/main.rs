//! Akagi 內建打法（native_bot 的四人模型）接到比賽用的 mjai 介面；協定見 bench/README.md。
//! 決定全部由 native_bot 的 Engine 做。只有它選的動作裁判不允許時，才在裁判給的動作裡
//! 挑它的模型評分最高的，並標 fill。
use std::io::{BufRead, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};

use anyhow::{anyhow, Result};
use native_bot::action_codec::action_index;
use native_bot::engine::{BotAction, Engine};
use riichienv_core::action::{Action, ActionType};
use riichienv_core::parser::mjai_to_tid;
use riichienv_core::replay::MjaiEvent;
use serde_json::{json, Value};

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}

fn tids(v: &Value) -> Vec<u8> {
    v.as_array().map(|a| a.iter().filter_map(|p| mjai_to_tid(p.as_str()?)).collect()).unwrap_or_default()
}

/// 牌種（赤五和普通五算同一種）
fn kind(pai: &str) -> Option<u8> {
    mjai_to_tid(pai).map(|t| t / 4)
}

fn sorted(mut v: Vec<u8>) -> Vec<u8> {
    v.sort_unstable();
    v
}

/// 模型的回答對應到裁判的哪一個動作；沒有就是裁判不允許
fn matching<'a>(want: &BotAction, possible: &'a [Value]) -> Option<&'a Value> {
    possible.iter().find(|p| match (text(p, "type"), want) {
        ("dahai", BotAction::Dahai { pai, tsumogiri }) => text(p, "pai") == pai && p["tsumogiri"] == *tsumogiri,
        ("reach", BotAction::Reach { .. }) | ("hora", BotAction::Hora { .. }) | ("ryukyoku", BotAction::Kyushu) | ("none", BotAction::Pass) => true,
        ("pon", BotAction::Pon { .. }) | ("daiminkan", BotAction::Daiminkan { .. }) => true,
        ("chi", BotAction::Chi { consumed, .. }) => {
            sorted(tids(&p["consumed"])) == sorted(consumed.iter().filter_map(|s| mjai_to_tid(s)).collect())
        }
        ("ankan", BotAction::Ankan { consumed }) => tids(&p["consumed"]).first().map(|t| t / 4) == consumed.first().and_then(|s| kind(s)),
        ("kakan", BotAction::Kakan { pai, .. }) => kind(text(p, "pai")) == kind(pai),
        _ => false,
    })
}

/// 裁判的動作在模型輸出裡的編號（用專案自己的編碼）
fn model_index(p: &Value) -> Option<usize> {
    let tile = mjai_to_tid(text(p, "pai"));
    let action = match text(p, "type") {
        "dahai" => Action::new(ActionType::Discard, tile, vec![], None),
        "reach" => Action::new(ActionType::Riichi, None, vec![], None),
        "chi" => Action::new(ActionType::Chi, tile, tids(&p["consumed"]), None),
        "pon" => Action::new(ActionType::Pon, tile, tids(&p["consumed"]), None),
        "daiminkan" => Action::new(ActionType::Daiminkan, tile, tids(&p["consumed"]), None),
        "ankan" => Action::new(ActionType::Ankan, None, tids(&p["consumed"]), None),
        "kakan" => Action::new(ActionType::Kakan, tile, tids(&p["consumed"]), None),
        "hora" => Action::new(ActionType::Ron, tile, vec![], None),
        "ryukyoku" => Action::new(ActionType::KyushuKyuhai, None, vec![], None),
        "none" => Action::new(ActionType::Pass, None, vec![], None),
        _ => return None,
    };
    action_index(&action, 4)
}

fn name(a: &BotAction) -> &'static str {
    match a {
        BotAction::Dahai { .. } => "切牌",
        BotAction::Reach { .. } => "立直",
        BotAction::Pon { .. } => "碰",
        BotAction::Chi { .. } => "吃",
        BotAction::Daiminkan { .. } | BotAction::Ankan { .. } | BotAction::Kakan { .. } => "槓",
        BotAction::Hora { .. } => "和牌",
        BotAction::Kyushu => "九種九牌",
        BotAction::Kita => "拔北",
        BotAction::Pass => "跳過",
    }
}

fn filled(action: &Value, why: String) -> Value {
    let mut out = action.clone();
    out["fill"] = why.into();
    out
}

fn answer(engine: &mut Engine, possible: &[Value]) -> Result<Value> {
    let find = |kind: &str| possible.iter().find(|p| text(p, "type") == kind);
    let Some(decision) = engine.decide()? else {
        // 原版在這裡回 none（沒有可選的動作）。輪到自己打牌時不能不打，才補摸切
        if let Some(none) = find("none") {
            return Ok(none.clone());
        }
        let cut = possible.iter().find(|p| p["tsumogiri"] == true).or(possible.first()).ok_or_else(|| anyhow!("沒有可選的動作"))?;
        return Ok(filled(cut, "模型沒有回答：摸切".into()));
    };
    if let Some(p) = matching(&decision.action, possible) {
        return Ok(p.clone());
    }
    let mut best: Option<(&Value, f32)> = None;
    for p in possible {
        // 同一個編號（赤五和普通五、手切和摸切）分數一樣：照專案的規則不先切赤五
        let Some(score) = model_index(p).and_then(|i| decision.logits.get(i).copied()) else { continue };
        let red = |v: &Value| text(v, "type") == "dahai" && text(v, "pai").ends_with('r');
        if best.is_none_or(|(b, s)| score > s || (score == s && red(b) && !red(p))) {
            best = Some((p, score));
        }
    }
    let (p, _) = best.ok_or_else(|| anyhow!("沒有可選的動作"))?;
    Ok(filled(p, format!("裁判不允許模型選的{}：改選分數次高的", name(&decision.action))))
}

/// 和 Akagi 的 convert::to_riichienv 一樣，只把座位編號改成字串
fn event(mut v: Value) -> Result<MjaiEvent> {
    if let Some(id) = v.get("id").and_then(Value::as_u64) {
        v["id"] = id.to_string().into();
    }
    Ok(serde_json::from_value(v)?)
}

fn guard<T>(f: impl FnOnce() -> Result<T>) -> Result<T> {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|_| Err(anyhow!("native_bot 內部當掉（見 stderr）")))
}

fn main() -> Result<()> {
    let mut engine = native_bot::defaults::engine(4, 0)?;
    // 狀態壞掉後到下一局之前都回報錯誤，不自己換打法
    let mut broken: Option<String> = None;
    let mut out = std::io::stdout().lock();
    for line in std::io::stdin().lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let v: Value = serde_json::from_str(&line)?;
        let kind = text(&v, "type").to_owned();
        if kind == "request_action" {
            let result = match &broken {
                Some(why) => Err(anyhow!("{why}")),
                None => guard(|| answer(&mut engine, v["possible_actions"].as_array().map_or(&[], |a| a.as_slice()))),
            };
            let mut reply = result.unwrap_or_else(|e| json!({ "type": "error", "message": format!("{e:#}") }));
            reply["seq"] = v["seq"].clone();
            writeln!(out, "{reply}")?;
            out.flush()?;
            continue;
        }
        if kind == "start_game" {
            engine.reset();
            engine.set_seat(v["id"].as_u64().unwrap_or(0) as u8);
        }
        if kind == "start_game" || kind == "start_kyoku" {
            broken = None;
        }
        if broken.is_none() {
            if let Err(e) = guard(|| {
                engine.feed(event(v)?);
                Ok(())
            }) {
                broken = Some(format!("處理 {kind} 失敗：{e:#}"));
            }
        }
    }
    Ok(())
}
