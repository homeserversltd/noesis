use xenia_kit::Render;
use crate::living::Document;
use maud::{html, Markup};
use xenia_kit::ux::{
    ActionRow, ActionRowSeats, Button, ButtonTone, Checkbox, Dialog, DialogId, DialogSeats,
    DialogSize, EditableTextBox, Input, LinkButton, Select, SelectOption, Size, Slider, Tone,
};
use xenia_kit::composite::{
    BlockGauge, BlockGaugeCell, BlockGaugeSeats, Choice, ChoiceOption, CollapsibleBubble,
    EmptyState, FieldHelp, FieldHelpSeats, FieldWithHelp, MarkTone, RangeField, RangeFieldSeats,
    RoleMark, ScaleTone, SettingRow, SettingRowSeats, SettingRows, StatusMark, Switch, BubbleCard,
    DrillDown, DrillDownRow, DrillDownRowSeats, DrillDownSeats, DrillDownView, DrillDownViewSeats,
    PaneFrame, PaneTone, DetailSheet, DetailFact, DetailGroup, DetailSheetSeats, DetailStatus,
    InlineControlRow,
};
use xenia_kit::present::Paragraph;
use super::{data, marker};

fn checkin_settings() -> Markup {
    let select = |seat, label: &str, choices| Select {
        aria_label: Some(label.into()), choices, seats: vec![marker(seat)], ..Default::default()
    };
    let frequency = select("data-memory-checkin-frequency", "Frequency",
        [("daily", "Daily"), ("weekdays", "Weekdays"), ("weekly", "Weekly"), ("monthly", "Monthly")]
            .into_iter().map(|(value, label)| SelectOption { value: value.into(), label: label.into(), ..Default::default() }).collect());
    let time = Input {
        kind: Some("time".into()), value: Some("09:00".into()), aria_label: Some("Time of day".into()),
        size: Some(Size::Small), compact: true, required: true,
        seats: vec![marker("data-memory-checkin-time")], ..Default::default()
    };
    let month_day = select("data-memory-checkin-month-day", "Day of the month",
        (1..=28).map(|day| SelectOption { value: day.to_string(), label: day.to_string(), ..Default::default() }).collect());
    html! {
        section data-memory-checkin aria-labelledby="memory-checkin-heading" {
            div class="memory-kanban-head" {
                h3 id="memory-checkin-heading" { "Proactive check-ins" }
                div class="memory-kanban-links" {
                    a href="/manual/homesi/hermes-config/#proactive-check-ins" target="_blank" rel="noopener noreferrer" { "How this works ↗" }
                }
            }
            (xenia_kit::explain_line!("Proactive check-ins", "Hermes quietly checks in on your schedule.", Does, "If nothing needs attention, Hermes stays silent."))
            fieldset data-memory-checkin-controls aria-labelledby="memory-checkin-heading" disabled {
                (Switch { label: "Proactive check-ins".into(), seats: vec![marker("data-memory-checkin-enabled")], ..Default::default() })
                div data-memory-checkin-picker hidden {
                    div data-memory-checkin-main {
                        (frequency) (time)
                        (Button { button_type: true, tone: Some(ButtonTone::Primary), size: Some(Size::Small),
                            seats: vec![marker("data-memory-checkin-save")], ..Button::new("Save schedule") })
                    }
                    div data-memory-checkin-week role="group" aria-label="Days of the week" hidden {
                        @for (day, label) in ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].into_iter().enumerate() {
                            (Checkbox { label: label.into(), name: Some("memory-checkin-weekday".into()),
                                value: Some(day.to_string()), size: Some(Size::Small), ..Default::default() })
                        }
                    }
                    div data-memory-checkin-month hidden { (month_day) }
                }
            }
            p data-memory-checkin-feedback role="status" {}
        }
    }
}

fn memory_max_dialog() -> Dialog {
    let seats = |name| vec![marker(name)];
    let view_seats = |view: &str| vec![data("data-memory-nap-view", view.into())];
    let button = |label: &str, tone| Button {
        button_type: true, tone, disabled: true, size: Some(Size::Small), ..Button::new(label)
    };
    let nap_toggle = Checkbox {
        label: "Run Nap automatically".into(), name: Some("memory-nap-toggle".into()),
        disabled: true, ..Default::default()
    };
    let nap_run = button("Run Nap now", None);
    // The kit renders DrillDownRows through DrillDown. Keep this row in the Nap card;
    // its target is a sibling of the outer overview, not another nested view.
    let filter_row = DrillDown {
        rows_label: "Nap settings".into(),
        rows: vec![DrillDownRow {
            label: "Filter rules · what Nap hides".into(),
            seats: DrillDownRowSeats { button: seats("data-memory-nap-filter-open"), ..Default::default() },
            ..Default::default()
        }],
        ..Default::default()
    };
    let built_in = BubbleCard {
        title: "Memory Max · Stored on your second drive · Checking…".into(),
        title_id: Some("memory-max-drive-label".into()),
        body: html! {
            p { "Memory Max is your assistant's long-term memory. It keeps what it learns on this HomeSI's second drive. The Text-to-Text model decides which facts are worth saving, and the Search model pulls up the right ones when they matter." }
            p data-memory-drive-notice role="status" hidden {}
        },
        ..Default::default()
    };
    let nap = BubbleCard {
        title: "Nap · Free tidy-up, right here".into(),
        title_id: Some("memory-nap-label".into()),
        badge: Some("Local".into()),
        badge_tone: Some(Tone::Success),
        seats: seats("data-memory-nap"),
        body: html! {
            p id="memory-nap-copy" { "Memory piles up clutter over time: repeats, out-of-date facts, and anything your filter rules call noise. Nap is a free cleanup that runs here on this HomeSI and marks that clutter so searches skip it. Nothing gets deleted. Nap and Dream can run together." }
            (nap_toggle)
            div class="memory-control-row" data-memory-nap-controls hidden {
                p data-memory-nap-status role="status" { "Checking Nap status…" }
                (nap_run)
            }
            p data-memory-nap-note hidden { "Reconnect the second drive to use Nap." }
            p data-memory-nap-feedback role="status" aria-live="polite" {}
            (filter_row)
        },
        ..Default::default()
    };
    let dream = BubbleCard {
        title: "Dream · Deeper cleanup in the cloud (paid)".into(),
        title_id: Some("memory-dream-label".into()),
        badge: Some("Cloud".into()),
        badge_tone: Some(Tone::Secondary),
        body: html! {
            p { "Dream is a deeper cleanup that Mem0's cloud service runs off-device. It requires a paid Mem0 account. It can replace out-of-date facts and combine repeats; some plans can also find bigger patterns across your memories." }
            p { "Dream and Nap can work side by side. If you pay for Dream, you can pause automatic Nap or keep its filter rules short. To do its work, Dream sends your memories to Mem0's servers." }
            div class="memory-dream-links" {
                a href="https://docs.mem0.ai/platform/features/dream" target="_blank" rel="noopener noreferrer" { "How Mem0 Dream works ↗" }
                a href="https://mem0.ai/pricing" target="_blank" rel="noopener noreferrer" { "Mem0 pricing ↗" }
            }
        },
        ..Default::default()
    };
    let copy_prompt = button("Copy prompt for your assistant", Some(ButtonTone::Secondary));
    let preview = CollapsibleBubble {
        title: "Show the prompt".into(),
        body: html! { pre class="memory-prompt-preview" data-memory-nap-prompt-preview {} },
        ..Default::default()
    };
    let editor = EditableTextBox {
        title: Some("Filter rules".into()),
        aria_label: Some("Filter rules".into()),
        rows: Some(10),
        placeholder: Some("{\n  \"keep_patterns\": [],\n  \"drop_sources\": [],\n  \"drop_patterns\": [],\n  \"max_batch\": 256\n}".into()),
        textarea_seats: seats("data-memory-nap-filter-input"),
        copy_label: Some("Copy rules".into()),
        copy_seats: seats("data-memory-nap-copy-json"),
        ..Default::default()
    };
    let filter_actions = ActionRow {
        seats: ActionRowSeats {
            back: seats("data-memory-nap-filter-reset"), confirm: seats("data-memory-nap-filter-save"),
            ..Default::default()
        },
        ..ActionRow::new(
            Button { button_type: true, disabled: true, tone: Some(ButtonTone::Secondary), ..Button::new("Clear all rules") },
            Button { button_type: true, disabled: true, tone: Some(ButtonTone::Primary), ..Button::new("Save rules") },
        )
    };
    let filter = DrillDownView {
        title: "Nap filter rules".into(),
        title_id: Some("memory-nap-filter-title".into()),
        seats: DrillDownViewSeats { section: view_seats("filter"), back: seats("data-memory-nap-filter-back") },
        body: html! {
            div class="memory-nap-filter" {
                p { "These rules are optional. They tell Nap what to leave alone and what to treat as noise. Text can match anywhere inside a memory, and capital letters don't matter." }
                ul class="memory-filter-keys" {
                    li { code { "keep_patterns" } ": words or phrases to protect. The drop rules never mark a memory that contains one." }
                    li { code { "drop_sources" } ": sources or channels to ignore. Memories that came from them are marked as noise." }
                    li { code { "drop_patterns" } ": words or phrases that mean noise. A memory that contains one is marked as noise." }
                    li { code { "max_batch" } ": the most not-yet-checked memories one Nap run will look at. A smaller number keeps each run short." }
                }
                p class="memory-copy" { "Not sure how to write these? Copy the prompt into ChatGPT or your local assistant, tell it in your own words what to keep and what to hide, then paste the rules it writes into the box. Before pasting into a cloud assistant, check the rules for anything private." }
                div data-memory-nap-copy-prompt { (copy_prompt) }
                (preview)
                (editor)
                div class="memory-filter-actions" {
                    (filter_actions)
                    p class="memory-copy" data-memory-nap-filter-drive hidden { "Reconnect the second drive to save filter rules." }
                    p data-memory-nap-filter-feedback role="status" aria-live="polite" { "Loading saved filter rules…" }
                }
            }
        },
        ..Default::default()
    };
    let drill_down = DrillDown {
        overview: html! {
            div class="ui-bubble-stack" { (built_in) (nap) (dream) }
            a class="memory-manual-link" data-memory-nap-guide hidden { "Read the Nap & Dream guide" }
        },
        views: vec![filter],
        seats: DrillDownSeats { overview: view_seats("overview"), ..Default::default() },
        ..Default::default()
    };
    let id = DialogId::new("memory-max-dialog").expect("literal dialog id");
    let dialog = Dialog::new(id, "Memory Max", DialogSize::Medium, drill_down.render())
        .with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() });
    dialog
}

pub(super) fn memory_panel(state: &Document) -> Markup {
    let empty_gpu = EmptyState { title: "No graphics card on this HomeSI".into(), why: Some("Local models load into a graphics card's own memory.".into()), next: Some("Add a graphics card to load models.".into()), ..Default::default() };
    let gauge = BlockGauge {
        seats: BlockGaugeSeats {
            gauge: vec![marker("data-memory-gauge")],
            reading: vec![marker("data-memory-reading")],
            preview: vec![marker("data-memory-preview")],
        },
        cells: vec![BlockGaugeCell {
            seats: vec![marker("data-memory-cell")],
            release_seats: vec![marker("data-memory-release")],
            ..Default::default()
        }],
        ..Default::default()
    };
    let rows = |label: &str, rows| SettingRows { label: label.into(), rows };
    let row = |action| SettingRow {
        action: Some(Button::new(action)),
        seats: SettingRowSeats { status: vec![marker("data-memory-row-status")], ..Default::default() },
        ..Default::default()
    };
    let hermes_brain = Switch { label: "Think with the model on this HomeSI".into(), disabled: true,
        description: Some("On uses the Text-to-Text model loaded here. Off uses your saved cloud service. It only changes when you flip it, and never jumps between the two on its own.".into()),
        seats: vec![marker("data-memory-hermes-local-brain")], ..Default::default() };
    let hermes_restart = Switch { label: "Restart the assistant after switching".into(), checked: true, disabled: true,
        seats: vec![marker("data-memory-hermes-restart")], ..Default::default() };
    let clear_non_brain = Button {
        button_type: true, disabled: true, size: Some(Size::Small),
        seats: vec![marker("data-memory-clear-non-brain")], ..Button::new("Unload all but Text-to-Text")
    };
    let roles_open = Button { button_type: true, size: Some(Size::Small),
        seats: vec![data("data-explain-cards-open", "model-roles".into())], ..Button::new("Model roles guide") };
    let roles_explain = xenia_kit::composite::ExplainCards { name: "model-roles".into(), cards: vec![
        xenia_kit::explain_card!("memory-card", "How the memory card works", "Your graphics card has a fixed amount of fast memory, drawn here as blocks.", Does, "Bigger models fill more blocks. Models on card answer right away; models on the shelf wait on disk until you load one."),
        xenia_kit::explain_card!("text-voice", "Text-to-Text & Voice-to-Text", "Your assistant can read, think, and write replies with the Text-to-Text model.", Does, "Voice-to-Text listens to speech and turns it into written words. Memory Max also uses Text-to-Text to pick out facts worth saving."),
        xenia_kit::explain_card!("search", "Memory Search", "The Search model turns each memory into a meaning fingerprint, so it can find related notes even when the wording differs.", Does, "Memory Max relies on Search to recall your past conversations."),
        xenia_kit::explain_card!("ranking", "Result Ranking", "The Ranking model reads the top search matches and puts the most useful ones first.", Does, "Load it when you want sharper recall from a large memory.").hidden(true),
        xenia_kit::explain_card!("image-to-text", "Image-to-Text", "A picture goes in and a written description comes out with Image-to-Text.", Does, "It takes up memory card blocks, so load it when you want your assistant to read images.").hidden(true),
        xenia_kit::explain_card!("text-to-voice", "Text-to-Voice", "Text-to-Voice turns written replies into spoken audio.", Does, "It takes up memory card blocks, so load it only when you want spoken answers.").hidden(true),
    ] };
    let assistant_id = DialogId::new("memory-assistant-dialog").expect("literal dialog id");
    let assistant_open = Button {
        size: Some(Size::Small), crown_dialog_open: Some(assistant_id.clone()),
        seats: vec![marker("data-memory-assistant-open")], ..Button::new("Settings…")
    };
    let assistant_actions = InlineControlRow {
        items: html! {
            (assistant_open)
            span data-memory-cloud-setup-card hidden {
                (LinkButton { href: "/dashboard/".into(), text: "Cloud setup…".into(),
                    tone: Some(ButtonTone::Secondary), size: Some(Size::Small), target: Some("_blank".into()),
                    rel: Some("noopener noreferrer".into()), ..Default::default() })
            }
        },
        seats: vec![],
    };
    let custom_tabs = InlineControlRow {
        items: html! {
            strong { "Custom tabs:" }
            span data-bind-show="forge.token_present" hidden[state.forge.token_present != Some(true)] {
                "Connected to HomeServer · "
                a href="https://home.arpa" target="_blank" rel="noopener noreferrer" { "Open HomeServer ↗" }
                " · "
                a href="/manual/services/your-own-tab/" target="_blank" rel="noopener noreferrer" { "Build a tab guide ↗" }
            }
            // A reachable Forge reading always carries a boolean token status.
            span data-bind-hide="forge.token_present" hidden[state.forge.token_present != Some(false)] {
                "Needs Forgejo token "
                (Button { button_type: true, tone: Some(ButtonTone::Secondary), size: Some(Size::Small),
                    seats: vec![marker("data-memory-open-keys")], ..Button::new("Open Your Keys") })
            }
        },
        seats: vec![],
    };
    let assistant_dialog = Dialog::new(assistant_id, "Hermes settings", DialogSize::Medium, html! {
        div class="ux-stack" {
            (xenia_kit::explain_line!("Hermes settings", "Choose where Hermes does its thinking.", Does, "You can also pick whether it works on task board cards by itself."))
            (hermes_brain)
            (hermes_restart)
            p data-memory-hermes-dialog-status role="status" { "Checking where your assistant is thinking…" }
            div data-memory-cloud-setup hidden {
                (LinkButton { href: "/dashboard/".into(), text: "Set up a cloud model in Hermes Dashboard ↗".into(),
                    tone: Some(ButtonTone::Secondary), size: Some(Size::Small), target: Some("_blank".into()),
                    rel: Some("noopener noreferrer".into()), ..Default::default() })
            }
            p data-memory-hermes-dialog-feedback role="status" aria-live="polite" {}
            section data-memory-kanban {
                div class="memory-kanban-head" {
                    h3 { "Task board" }
                    div class="memory-kanban-links" {
                        a href="/dashboard/kanban" target="_blank" rel="noopener noreferrer" { "Open task board ↗" }
                        a href="/manual/homesi/kanban/" target="_blank" rel="noopener noreferrer" { "How this works ↗" }
                    }
                }
                (xenia_kit::explain_line!("Task board", "Your task board holds cards for jobs the assistant can work on.", Does, "Pick HomeSI's checked queue, Hermes's specialist team, or move cards by hand."))
                (Choice {
                    name: "kanban-manager".into(), label: "Task board manager".into(), inline: true,
                    options: vec![
                        ChoiceOption { value: "ours".into(), title: "HomeSI Orchestrator".into(), line: "One assistant with a gatekeeper. Wakes on board changes, checks that each card is clear before starting, keeps your card list intact, and runs all work through your main assistant.".into(), ..Default::default() },
                        ChoiceOption { value: "theirs".into(), title: "Hermes Built-in".into(), line: "Multi-agent team scheduler. Checks your boards every 60 seconds and routes cards straight to named specialist profiles, each with its own memory and workspace.".into(), ..Default::default() },
                        ChoiceOption { value: "none".into(), title: "Off".into(), line: "Manual only. Nothing runs on its own — cards move only when you move or run them yourself.".into(), ..Default::default() },
                    ], ..Default::default()
                })
                p data-memory-kanban-feedback role="status" aria-live="polite" {}
            }
            (checkin_settings())
        }
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() });
    let max_dialog = memory_max_dialog();
    let memory_max_open = Button {
        size: Some(Size::Small), crown_dialog_open: Some(max_dialog.id.clone()),
        seats: vec![marker("data-memory-max-open")], ..Button::new("Manage…")
    };

    let seat = |name| vec![marker(name)];
    let sheet = DetailSheet {
        role: Some(StatusMark::new(MarkTone::Idle, "Role")),
        groups: vec![DetailGroup {
            label: "File facts".into(),
            facts: [("Vectors", "vectors"), ("Pooling", "pooling"), ("Reasoning", "reasoning"),
                ("Projector", "mmproj"),
                ("Architecture", "architecture"), ("Size on disk", "bytes"), ("Blocks on this card", "blocks"),
                ("Parameters", "parameters"), ("Trained context", "context"), ("Quantization", "quantisation"),
                ("License", "licence")].into_iter().map(|(label, key)| DetailFact {
                    label: label.into(), value: String::new(), seats: vec![data("data-memory-sheet-fact", key.into())],
                }).collect(),
            seats: seat("data-memory-sheet-facts"),
        }],
        status: Some(DetailStatus { label: "Card status".into(), mark: StatusMark::new(MarkTone::Idle, "Card status"), action: None }),
        seats: DetailSheetSeats {
            name: seat("data-memory-sheet-name"), subtitle: seat("data-memory-sheet-subtitle"),
            role: seat("data-memory-sheet-role"), status: seat("data-memory-sheet-status"),
            ..Default::default()
        },
        ..Default::default()
    };
    let field_help = |key: &str, label: &str| FieldHelp {
        id: Some(format!("memory-help-{key}")),
        aria_label: Some(format!("Explain {label}")),
        seats: FieldHelpSeats {
            root: vec![data("data-memory-help", key.into())],
            description: vec![data("data-memory-help-part", "description".into())],
            declared: vec![data("data-memory-help-part", "declared".into())],
            primitive_meaning: vec![data("data-memory-help-part", "primitive".into())],
            change_cost: vec![data("data-memory-help-part", "cost".into())],
            warning: vec![data("data-memory-help-part", "warning".into())],
            ..Default::default()
        },
        ..Default::default()
    };
    let runtime_select = |label: &str, key: &str, default: &str, options: &[(&str, &str)]| {
        let input_id = format!("memory-setting-{key}");
        let help = field_help(key, label);
        let control = Select {
            id: Some(input_id.clone()),
            aria_describedby: help.id.clone(),
            seats: vec![data("data-memory-setting", key.into())],
            choices: std::iter::once(SelectOption { value: String::new(), label: default.into(), ..Default::default() })
                .chain(options.iter().map(|(value, word)| SelectOption { value: (*value).into(), label: (*word).into(), ..Default::default() })).collect(),
            ..Default::default()
        };
        FieldWithHelp {
            label: label.into(),
            label_for: Some(input_id),
            help,
            control: control.render(),
            ..Default::default()
        }
    };
    let runtime_number = |label: &str, key: &str, placeholder: &str, min: Option<&str>, max: Option<&str>, step: &str| {
        let input_id = format!("memory-setting-{key}");
        let help = field_help(key, label);
        let control = Input {
            id: Some(input_id.clone()),
            kind: Some("number".into()),
            min: min.map(str::to_owned),
            max: max.map(str::to_owned),
            step: Some(step.into()),
            placeholder: Some(placeholder.into()),
            aria_describedby: help.id.clone(),
            compact: true,
            seats: vec![data("data-memory-setting", key.into())],
            ..Default::default()
        };
        FieldWithHelp {
            label: label.into(),
            label_for: Some(input_id),
            help,
            control: control.render(),
            ..Default::default()
        }
    };
    let runtime_text = |label: &str, key: &str, placeholder: &str, maxlength: usize| {
        let input_id = format!("memory-setting-{key}");
        let help = field_help(key, label);
        let control = Input {
            id: Some(input_id.clone()),
            kind: Some("text".into()),
            maxlength: Some(maxlength),
            placeholder: Some(placeholder.into()),
            aria_describedby: help.id.clone(),
            compact: true,
            seats: vec![data("data-memory-setting", key.into())],
            ..Default::default()
        };
        FieldWithHelp {
            label: label.into(),
            label_for: Some(input_id),
            help,
            control: control.render(),
            ..Default::default()
        }
    };
    let modes = [("auto", "Auto"), ("on", "On"), ("off", "Off")];
    let kv_types = [
        ("f32", "f32"), ("f16", "f16"), ("bf16", "bf16"), ("q8_0", "q8_0"), ("q5_1", "q5_1"),
        ("q5_0", "q5_0"), ("q4_1", "q4_1"), ("q4_0", "q4_0"), ("iq4_nl", "iq4_nl"),
    ];
    let ui_choices = [("true", "Enabled"), ("false", "Disabled")];
    let pooling_choices = [
        ("none", "None"), ("mean", "Mean"), ("cls", "CLS"), ("last", "Last"), ("rank", "Rank"),
    ];
    let reasoning_format_choices = [
        ("none", "None"), ("deepseek", "deepseek"), ("deepseek-legacy", "deepseek-legacy"),
    ];
    let rope_scaling_choices = [
        ("none", "None"), ("linear", "Linear"), ("yarn", "YaRN"),
    ];
    let chat_template_names = [
        "bailing", "bailing-think", "bailing2", "chatglm3", "chatglm4", "chatml", "command-r",
        "deepseek", "deepseek-ocr", "deepseek2", "deepseek3", "exaone-moe", "exaone3", "exaone4",
        "falcon3", "gemma", "gigachat", "glmedge", "gpt-oss", "granite", "granite-4.0",
        "granite-4.1", "grok-2", "hunyuan-dense", "hunyuan-moe", "hunyuan-vl", "kimi-k2",
        "llama2", "llama2-sys", "llama2-sys-bos", "llama2-sys-strip", "llama3", "llama4",
        "megrez", "minicpm", "mistral-v1", "mistral-v3", "mistral-v3-tekken", "mistral-v7",
        "mistral-v7-tekken", "monarch", "openchat", "orion", "pangu-embedded", "phi3", "phi4",
        "rwkv-world", "seed_oss", "smolvlm", "solar-open", "vicuna", "vicuna-orca", "yandex",
        "zephyr",
    ];
    let chat_template_choices: Vec<(&str, &str)> = chat_template_names.iter().map(|name| (*name, *name)).collect();
    let ctx_help = field_help("ctx", "Context window (tokens)");
    let ctx_field = RangeField {
        label: "Context window (tokens)".into(),
        slider: Slider { min: 0, max: 1, value: 0, step: Some(1), ..Default::default() },
        input: Input {
            id: Some("memory-ctx-input".into()),
            kind: Some("number".into()),
            min: Some("1".into()),
            step: Some("1".into()),
            aria_describedby: ctx_help.id.clone(),
            required: true,
            compact: true,
            ..Default::default()
        },
        help: Some(ctx_help),
        min_label: Some("1".into()),
        reset_label: Some("Model default".into()),
        reset_hidden: true,
        seats: RangeFieldSeats {
            root: seat("data-memory-ctx-field"),
            slider: seat("data-memory-ctx-slider"),
            input: vec![data("data-memory-setting", "ctx".into())],
            reset: seat("data-memory-ctx-reset"),
            min_label: seat("data-memory-ctx-min"),
            max_label: seat("data-memory-ctx-max"),
            ceiling_label: seat("data-memory-ctx-ceiling"),
            hint: seat("data-memory-ctx-hint"),
        },
        ..Default::default()
    };
    let sheet_gauge = BlockGauge {
        name: "Card preview".into(),
        seats: BlockGaugeSeats {
            gauge: seat("data-memory-sheet-gauge"),
            reading: seat("data-memory-sheet-reading"),
            preview: seat("data-memory-sheet-preview"),
        },
        cells: vec![BlockGaugeCell {
            seats: seat("data-memory-sheet-cell"),
            release_seats: seat("data-memory-sheet-release"),
            ..Default::default()
        }],
        ..Default::default()
    };
    let advanced_settings = CollapsibleBubble {
        title: "Advanced settings".into(),
        line: "Using defaults".into(),
        open: false,
        seats: seat("data-memory-advanced"),
        body: html! {
            div class="ux-stack" {
                section data-memory-advanced-group {
                    h4 { "Memory & performance" }
                    (runtime_select("Flash attention", "flash_attn", "Default", &modes))
                    (runtime_number("Batch size", "batch", "Default", Some("1"), None, "1"))
                    (runtime_number("Micro-batch size", "ubatch", "Default", Some("1"), None, "1"))
                    (runtime_number("Parallel requests", "parallel", "Default (1)", Some("1"), None, "1"))
                    (runtime_number("RAM cache limit (MiB)", "cache_ram", "Default", Some("0"), None, "1"))
                }
                section data-memory-advanced-group {
                    h4 { "Hardware & offload" }
                    (runtime_number("GPU layers", "gpu_layers", "Default (all)", Some("0"), Some("65535"), "1"))
                    (runtime_select("Keep context cache on GPU", "kv_offload", "Default", &ui_choices))
                    (runtime_select("Memory-map model file", "mmap", "Default", &ui_choices))
                    (runtime_number("CPU threads", "threads", "Default", Some("1"), Some("256"), "1"))
                    (runtime_number("CPU batch threads", "threads_batch", "Default", Some("1"), Some("256"), "1"))
                    div class="ux-stack" data-memory-setting-roles="brain eye" hidden {
                        (runtime_select("Run expert weights on CPU", "cpu_moe", "Default", &ui_choices))
                        (runtime_number("Expert layers on CPU", "n_cpu_moe", "Default", Some("0"), Some("65535"), "1"))
                        (runtime_select("Full sliding-window cache", "swa_full", "Default", &ui_choices))
                    }
                }
                section data-memory-advanced-group {
                    h4 { "Chat & reasoning" }
                    div class="ux-stack" data-memory-setting-roles="brain" hidden {
                        (runtime_number("Reasoning budget (tokens)", "reasoning_budget", "Default", Some("-1"), None, "1"))
                        (runtime_select("Reasoning output format", "reasoning_format", "Default", &reasoning_format_choices))
                    }
                    div class="ux-stack" data-memory-setting-roles="brain eye" hidden {
                        (runtime_select("Use Jinja chat templates", "jinja", "Default", &ui_choices))
                        (runtime_select("Built-in chat template", "chat_template", "Default", &chat_template_choices))
                    }
                    (runtime_text("Model alias", "alias", "Default", 128))
                }
                section data-memory-advanced-group data-memory-setting-roles="brain eye" hidden {
                    h4 { "Sampling defaults" }
                    (runtime_number("Default temperature", "temp", "Default", Some("0"), None, "any"))
                    (runtime_number("Default top-p", "top_p", "Default", Some("0"), Some("1"), "any"))
                    (runtime_number("Default min-p", "min_p", "Default", Some("0"), Some("1"), "any"))
                    (runtime_number("Default repeat penalty", "repeat_penalty", "Default", Some("0"), None, "any"))
                    (runtime_number("Default presence penalty", "presence_penalty", "Default", Some("-2"), Some("2"), "any"))
                    (runtime_number("Default frequency penalty", "frequency_penalty", "Default", Some("-2"), Some("2"), "any"))
                    (runtime_number("Default top-k", "top_k", "Default", Some("0"), None, "1"))
                    (runtime_number("Repeat penalty window", "repeat_last_n", "Default", Some("-1"), None, "1"))
                    (runtime_number("Default random seed", "seed", "Default", Some("-1"), Some("4294967294"), "1"))
                    (runtime_number("Default reply token limit", "n_predict", "Default", Some("-1"), None, "1"))
                }
                section data-memory-advanced-group data-memory-setting-roles="brain eye" hidden {
                    h4 { "RoPE & YaRN scaling" }
                    (runtime_select("Context scaling method", "rope_scaling", "Default", &rope_scaling_choices))
                    (runtime_number("Context scale factor", "rope_scale", "Default", Some("0"), None, "any"))
                    (runtime_number("Position frequency base", "rope_freq_base", "Default", Some("0"), None, "any"))
                    (runtime_number("Position frequency scale", "rope_freq_scale", "Default", Some("0"), None, "any"))
                    (runtime_number("YaRN extrapolation factor", "yarn_ext_factor", "Default", Some("-1"), Some("1"), "any"))
                    (runtime_number("YaRN attention factor", "yarn_attn_factor", "Default", Some("-1"), None, "any"))
                    (runtime_number("YaRN fast beta", "yarn_beta_fast", "Default", Some("-1"), None, "any"))
                    (runtime_number("YaRN slow beta", "yarn_beta_slow", "Default", Some("-1"), None, "any"))
                    (runtime_number("YaRN original context", "yarn_orig_ctx", "Default", Some("0"), None, "1"))
                }
                section data-memory-advanced-group {
                    h4 { "Network & access" }
                    (runtime_text("Bind address (IPv4)", "host", "Default (127.0.0.1)", 45))
                    (runtime_select("Server web interface", "ui", "Default (enabled)", &ui_choices))
                    aside data-memory-host-warning role="note" hidden {
                        (StatusMark::new(MarkTone::Moving, "Network access"))
                        p data-memory-host-warning-message {}
                    }
                }
            }
        },
        ..Default::default()
    };
    let sheet_actions = ActionRow {
        seats: ActionRowSeats { confirm: seat("data-memory-sheet-slot"), ..Default::default() },
        ..ActionRow::new(Button::dismiss("Cancel"), Button { button_type: true, disabled: true, ..Button::new("Load") })
    };
    let save_id = DialogId::new("memory-save-dialog").expect("literal dialog id");
    let mut save_dialog = Dialog::new(save_id, "Model details", DialogSize::Medium, html! {
        template data-memory-save-sheet {
            div {
                (sheet)
                section class="ui-detail-sheet__group" data-memory-sheet-sidecar hidden {
                    p class="ui-detail-sheet__group-label" { "Model notes" }
                    p data-memory-sheet-summary hidden {}
                    p data-memory-sheet-notes hidden {}
                }
                section class="ui-detail-sheet__group" data-memory-sheet-effective hidden {
                    div class="ui-field-head" {
                        p class="ui-detail-sheet__group-label" { "Active on server" }
                        span data-memory-sheet-effective-status { (StatusMark::new(MarkTone::Idle, "Unknown")) }
                    }
                    dl data-memory-sheet-effective-served {}
                    div data-memory-sheet-effective-launched-group hidden {
                        p { "Launch arguments" }
                        dl data-memory-sheet-effective-launched hidden {}
                    }
                    aside data-memory-sheet-effective-divergences role="note" hidden {
                        (StatusMark::new(MarkTone::Moving, "Active settings differ"))
                        ul data-memory-sheet-effective-divergence-list {}
                    }
                }
                aside class="ui-detail-sheet__group" data-memory-sheet-dim-warning role="note" hidden {
                    (StatusMark::new(MarkTone::Moving, "Search vectors will change"))
                    p id="memory-save-dimension-message" data-memory-sheet-dim-message {}
                }
                fieldset class="ui-detail-sheet__group ux-stack" data-memory-sheet-settings hidden {
                    legend class="ui-detail-sheet__group-label" { "Runtime settings" }
                    div data-memory-schema-notice role="status" hidden {
                        p { "Explanations unavailable." }
                        (Button { button_type: true, tone: Some(ButtonTone::Secondary), size: Some(Size::Small), seats: seat("data-memory-schema-retry"), ..Button::new("Retry") })
                    }
                    (ctx_field)
                    (sheet_gauge)
                    div data-memory-kv-grid {
                        (runtime_select("KV cache — Key", "cache_type_k", "Default (f16)", &kv_types))
                        (runtime_select("KV cache — Value", "cache_type_v", "Default (f16)", &kv_types))
                    }
                    div data-memory-setting-roles="brain" hidden {
                        (runtime_select("Reasoning", "reasoning", "Default", &modes))
                    }
                    div data-memory-setting-roles="embed rerank" hidden {
                        (runtime_select("Pooling", "pooling", "Model default", &pooling_choices))
                    }
                    (advanced_settings)
                }
                p class="ui-input-error" data-memory-sheet-feedback role="status" hidden {}
            }
        }
        div data-memory-sheet-body {}
    }).with_seats(DialogSeats { close: vec![marker("data-noesis-dialog-close")], ..Default::default() });
    save_dialog.actions = Some(sheet_actions.render());

    let gpu = state.system.gpu.as_ref();
    let gpu_vram = state.system.gpu_vram.as_ref();
    html! {
        input type="hidden" data-memory-revision data-bind-attr="value:memory.rev" value=[state.memory.rev.map(|rev| rev.to_string())];
        input type="hidden" data-assistant-revision data-bind-attr="value:memory.assistant_rev" value=[state.memory.assistant_rev.map(|rev| rev.to_string())];
        template data-memory-empty { (empty_gpu) }
        template data-memory-card { div class="memory-gauge-frame" data-explain-part="memory-card" { (gauge) } }
        template data-memory-panes {
            div class="memory-panes" data-memory-panes {
                (PaneFrame { tone: PaneTone::Accent, title: Some("Loaded in Memory".into()), head_actions: Some(clear_non_brain.render()),
                    seats: vec![marker("data-memory-slots"), data("data-memory-pane", "on-card".into())],
                    body: html! { (xenia_kit::explain_line!("Model roles", "Each slot runs one job: Text-to-Text writes, Voice-to-Text listens, and Search finds memories.", Limit, "They share GPU blocks, so unload what you aren't using.")) (rows("Model slots", vec![])) div { (roles_open) } }, ..Default::default() })
                (PaneFrame { tone: PaneTone::Info, title: Some("Model shelf".into()),
                    seats: vec![marker("data-memory-shelf"), data("data-memory-pane", "shelf".into())],
                    body: html! {
                        (xenia_kit::explain_line!("Model shelf", "Smaller local models work well for everyday private chat.", Does, "For Rust custom tabs, load a stronger coding model or connect a cloud provider in Hermes Assistant."))
                        (rows("Model shelf", vec![]))
                    }, ..Default::default() })
            }
        }
        template data-memory-slot { (rows("Model slots", vec![row("Eject")])) }
        template data-memory-shelf-row { (rows("Model shelf", vec![row("Load")])) }
        template data-memory-oversized {
            (CollapsibleBubble { seats: vec![marker("data-memory-shelf-oversized")], body: html! {
                (Paragraph { text: "Larger coding models need more graphics memory than this HomeSI has. Connect a cloud provider in Hermes Assistant for heavier coding work.".into() })
                (rows("Oversized models", vec![]))
            }, ..Default::default() })
        }
        template data-memory-save-opener { (Button { button_type: true, tone: Some(ButtonTone::Secondary), size: Some(Size::Small), seats: vec![marker("data-memory-save-opener")], ..Button::new("") }) }
        @for (slot, tone, word) in [
            ("brain", ScaleTone::Accent, "Text-to-Text"), ("embed", ScaleTone::Warning, "Search"),
            ("ear", ScaleTone::Success, "Voice-to-Text"), ("rerank", ScaleTone::Muted, "Ranking"),
            ("eye", ScaleTone::Success, "Image-to-Text"), ("mouth", ScaleTone::Warning, "Text-to-Voice"),
        ] {
            template data-memory-role=(slot) { (RoleMark::new(tone, word)) }
        }
        div class="memory-layout" id="pane-memory" {
            div class="memory-panes" {
                (PaneFrame {
                    tone: PaneTone::Accent, title: Some("Hermes Assistant".into()), head_actions: Some(assistant_actions.render()),
                    seats: vec![marker("data-memory-assistant"), data("data-memory-pane", "assistant".into())],
                    body: html! {
                        (xenia_kit::explain_line!("Hermes", "Hermes is the assistant you chat with.", Does, "Choose if it thinks on this HomeSI or in the cloud, and whether it picks up task board cards on its own."))
                        p { strong { "Thinks with: " } span data-memory-hermes-status aria-live="polite" { (state.memory.assistant_model.as_deref().unwrap_or("Checking…")) } }
                        p { strong { "Task board: " } span data-memory-kanban-status aria-live="polite" { (state.memory.assistant_kanban.as_deref().unwrap_or("Checking…")) } " · " a href="/dashboard/kanban" target="_blank" rel="noopener noreferrer" { "Open task board ↗" } }
                        p { strong { "Check-ins: " } span data-memory-checkin-status aria-live="polite" { (state.memory.assistant_checkin.as_deref().unwrap_or("Checking…")) } }
                        div data-memory-custom-tabs hidden[state.forge.reachable != Some(true)] data-bind-show="forge.reachable" {
                            (custom_tabs)
                        }
                        p data-memory-hermes-feedback role="status" aria-live="polite" {}
                    }, ..Default::default()
                })
                (PaneFrame { tone: PaneTone::Info, title: Some("GPU activity & VRAM".into()),
                    seats: vec![data("data-memory-pane", "gpu".into())], body: html! {
                    div class="memory-gpu-live" data-memory-gpu-live data-bind-show="system.gpu" hidden[gpu.is_none()] {
                        strong { "GPU load" }
                        meter class="memory-gpu-meter" min="0" max="100" high="85" aria-label="GPU load"
                            hidden[gpu.and_then(|g| g.width).is_none()]
                            data-bind-attr="value:system.gpu.width" value=[gpu.and_then(|g| g.width)] {}
                        span data-bind="system.gpu.label" { (gpu.and_then(|g| g.label.as_deref()).unwrap_or_default()) }
                        span data-memory-gpu-sensors {
                            ([&state.system.gpu_temperature, &state.system.gpu_power, &state.system.gpu_fan]
                                .into_iter().filter_map(|sensor| sensor.as_deref()).collect::<Vec<_>>().join(" · "))
                        }
                    }
                    div class="memory-gpu-live" data-memory-vram-live data-bind-show="system.gpu_vram" hidden[gpu_vram.is_none()] {
                        strong { "VRAM" }
                        meter class="memory-gpu-meter" min="0" max="100" high="90" aria-label="VRAM usage"
                            hidden[gpu_vram.and_then(|g| g.width).is_none()]
                            data-bind-attr="value:system.gpu_vram.width" value=[gpu_vram.and_then(|g| g.width)] {}
                        span data-bind="system.gpu_vram.label" { (gpu_vram.and_then(|g| g.label.as_deref()).unwrap_or_default()) }
                        span data-bind="system.gpu_vram.details" { (gpu_vram.and_then(|g| g.details.as_deref()).unwrap_or_default()) }
                    }
                    div data-memory-gauge-host {}
                }, ..Default::default() })
            }
            div {
                div data-memory-content {
                    (EmptyState { title: "Checking this HomeSI’s models".into(),
                        why: Some("Your model slots and available graphics memory will appear here.".into()),
                        ..Default::default() })
                }
                p data-memory-feedback role="status" aria-live="polite" {}
            }
            (PaneFrame { tone: PaneTone::Accent, title: Some("Memory Max".into()),
                seats: vec![marker("data-memory-longterm"), data("data-memory-pane", "memory-max".into()), marker("data-initial-hidden")],
                head_actions: Some(html! {
                    span class="ui-badge ui-badge--small ui-badge--secondary" data-memory-longterm-state role="status" { "Checking…" }
                    (memory_max_open)
                }), body: html! {
                    p class="memory-copy" data-memory-drive-status role="status" { "Second drive: Checking…" }
                    p class="memory-copy" { "Your assistant's long-term memory. It lives on this HomeSI's second drive and uses the Text-to-Text and Search models to save and find things." }
                    p class="memory-copy" data-memory-nap-summary role="status" { "Nap: Checking…" }
                }, ..Default::default() })
        }
        // Keep #memory-max-dialog outside the refreshable memory and gauge hosts.
        (assistant_dialog)
        (max_dialog)
        (save_dialog)
        (roles_explain)
    }
}
