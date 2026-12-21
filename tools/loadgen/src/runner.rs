use crate::{
    api::{self, EvalSession},
    config::Config,
    editor::{self, EditorSpec, Outcome, SharedState},
    latency::Latency,
    report::{Ops, Report},
};
use anyhow::{Context, Result, bail};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, atomic::AtomicUsize},
    time::Duration,
};
use tokio::{sync::Barrier, task::JoinSet, time::Instant};

pub(crate) async fn run(config: Config) -> Result<Value> {
    let started = Instant::now();
    let latency = Arc::new(Latency::new());
    let session = api::create_eval_session(&config.api_url).await?;
    let workspace =
        api::board_workspace(&config.api_url, &session.owner_token, &session.board_id).await?;
    let board_ids = create_boards(&config, &session, &workspace).await?;
    let specs = build_specs(&session, &board_ids, config.editors_per_board);
    let editor_count = specs.len();
    let barrier = Arc::new(Barrier::new(editor_count + 1));
    let shared = Arc::new(SharedState {
        api_url: config.api_url.clone(),
        sync_urls: config.sync_urls.clone(),
        origin: config.origin.clone(),
        rate: config.rate,
        duration: config.duration,
        settle: config.settle,
        latency: Arc::clone(&latency),
        barrier: Arc::clone(&barrier),
        next_url: AtomicUsize::new(0),
    });
    let mut tasks = JoinSet::new();
    for spec in specs {
        let shared = Arc::clone(&shared);
        tasks.spawn(async move { editor::run(spec, shared).await });
    }
    if tokio::time::timeout(Duration::from_mins(1), barrier.wait())
        .await
        .is_err()
    {
        tasks.abort_all();
        bail!("editors did not connect within 60 seconds");
    }
    let mut outcomes = Vec::with_capacity(editor_count);
    let mut errors = 0_usize;
    let limit = config.duration + config.settle + Duration::from_mins(1);
    let collected = tokio::time::timeout(limit, async {
        while let Some(joined) = tasks.join_next().await {
            match joined {
                Ok(Ok(outcome)) => outcomes.push(outcome),
                Ok(Err(error)) => {
                    errors += 1;
                    eprintln!("loadgen: editor failed: {error:#}");
                }
                Err(error) => {
                    errors += 1;
                    eprintln!("loadgen: editor task failed: {error}");
                }
            }
        }
    })
    .await;
    if collected.is_err() {
        tasks.abort_all();
        bail!("editors did not finish within the expected time");
    }
    let report = summarize(&config, &outcomes, errors, &latency, started.elapsed());
    serde_json::to_value(report).context("serialize report")
}

async fn create_boards(
    config: &Config,
    session: &EvalSession,
    workspace: &str,
) -> Result<Vec<String>> {
    let mut boards = vec![session.board_id.clone()];
    if config.boards <= 1 {
        return Ok(boards);
    }
    let mut tasks = JoinSet::new();
    for index in 1..config.boards {
        let api_url = config.api_url.clone();
        let token = session.owner_token.clone();
        let workspace = workspace.to_owned();
        tasks.spawn(async move {
            api::create_board(&api_url, &token, &workspace, &format!("Load board {index}")).await
        });
    }
    while let Some(joined) = tasks.join_next().await {
        boards.push(joined.context("board creation task failed")??);
    }
    Ok(boards)
}

fn build_specs(
    session: &EvalSession,
    board_ids: &[String],
    editors_per_board: usize,
) -> Vec<EditorSpec> {
    let mut specs = Vec::with_capacity(board_ids.len() * editors_per_board);
    for (board, board_id) in board_ids.iter().enumerate() {
        for editor in 0..editors_per_board {
            let token = if editor % 2 == 0 {
                &session.owner_token
            } else {
                &session.editor_token
            };
            specs.push(EditorSpec {
                board,
                editor,
                board_id: board_id.clone(),
                token: token.clone(),
            });
        }
    }
    specs
}

fn score_board(list: &[&Outcome], expected_editors: usize) -> bool {
    if list.len() != expected_editors {
        return false;
    }
    let Some(first) = list.first() else {
        return false;
    };
    let expected: usize = list.iter().map(|outcome| outcome.created).sum();
    list.iter()
        .all(|outcome| outcome.objects == expected && outcome.hash == first.hash)
}

fn summarize(
    config: &Config,
    outcomes: &[Outcome],
    errors: usize,
    latency: &Latency,
    elapsed: Duration,
) -> Report {
    let mut per_board: HashMap<usize, Vec<&Outcome>> = HashMap::new();
    for outcome in outcomes {
        per_board.entry(outcome.board).or_default().push(outcome);
    }
    let boards_converged = (0..config.boards)
        .filter(|board| {
            per_board
                .get(board)
                .is_some_and(|list| score_board(list, config.editors_per_board))
        })
        .count();
    let create: usize = outcomes.iter().map(|outcome| outcome.created).sum();
    let moved: usize = outcomes.iter().map(|outcome| outcome.moved).sum();
    let reconnects: usize = outcomes.iter().map(|outcome| outcome.reconnects).sum();
    let summary = latency.summary();
    let observations = summary.count;
    Report {
        label: config.label.clone(),
        boards: config.boards,
        editors_per_board: config.editors_per_board,
        rate: config.rate,
        duration_seconds: config.duration.as_secs_f64(),
        ops: Ops {
            create,
            r#move: moved,
            total: create + moved,
        },
        observations,
        latency_ms: summary,
        reconnects,
        errors,
        converged: errors == 0 && boards_converged == config.boards,
        boards_converged,
        elapsed_seconds: (elapsed.as_secs_f64() * 1000.0).round() / 1000.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::latency::Latency;

    fn outcome(board: usize, created: usize, objects: usize, hash: &str) -> Outcome {
        Outcome {
            board,
            created,
            moved: 0,
            reconnects: 0,
            hash: hash.to_owned(),
            objects,
        }
    }

    #[test]
    fn scores_converged_boards() {
        let outcomes = [
            outcome(0, 2, 3, "aa"),
            outcome(0, 1, 3, "aa"),
            outcome(1, 1, 1, "bb"),
        ];
        assert!(score_board(&[&outcomes[0], &outcomes[1]], 2));
        assert!(!score_board(&[&outcomes[0], &outcomes[1]], 3));
        assert!(!score_board(&[&outcomes[0]], 1));
        let mismatch = [outcome(0, 1, 1, "aa"), outcome(0, 1, 1, "cc")];
        assert!(!score_board(&[&mismatch[0], &mismatch[1]], 2));
        let count_mismatch = [outcome(0, 1, 1, "aa"), outcome(0, 1, 2, "aa")];
        assert!(!score_board(&[&count_mismatch[0], &count_mismatch[1]], 2));
        assert!(!score_board(&[], 0));
    }

    #[test]
    fn summarizes_reports() {
        let config = Config {
            boards: 1,
            editors_per_board: 2,
            label: Some("T".into()),
            ..Config::default()
        };
        let latency = Latency::new();
        latency.record_apply("m:0:0:1".into());
        latency.observe("m:0:0:1");
        let outcomes = [outcome(0, 1, 1, "aa"), outcome(0, 0, 1, "aa")];
        let report = summarize(&config, &outcomes, 0, &latency, Duration::from_millis(1500));
        assert_eq!(report.label.as_deref(), Some("T"));
        assert_eq!(report.ops.total, 1);
        assert_eq!(report.observations, 1);
        assert_eq!(report.boards_converged, 1);
        assert!(report.converged);
        assert!((report.elapsed_seconds - 1.5).abs() < f64::EPSILON);
        let failed = summarize(&config, &outcomes, 1, &latency, Duration::from_secs(1));
        assert!(!failed.converged);
    }

    #[test]
    fn builds_specs_for_each_board_and_editor() {
        let session = EvalSession {
            board_id: "b0".into(),
            owner_token: "owner".into(),
            editor_token: "editor".into(),
        };
        let boards = vec!["b0".to_owned(), "b1".to_owned()];
        let specs = build_specs(&session, &boards, 3);
        assert_eq!(specs.len(), 6);
        assert_eq!(specs[0].board, 0);
        assert_eq!(specs[0].editor, 0);
        assert_eq!(specs[0].token, "owner");
        assert_eq!(specs[1].token, "editor");
        assert_eq!(specs[5].board, 1);
        assert_eq!(specs[5].board_id, "b1");
    }
}
