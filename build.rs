use std::process::Command;

fn valid_sha(value: &str) -> bool {
    value.len() == 40 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn main() {
    println!("cargo:rerun-if-env-changed=NOESIS_BUILD_SHA");
    println!("cargo:rerun-if-env-changed=CI_COMMIT_SHA");
    println!("cargo:rerun-if-changed=.git/HEAD");
    println!("cargo:rerun-if-changed=.git/packed-refs");
    if let Ok(head) = std::fs::read_to_string(".git/HEAD") {
        if let Some(reference) = head.trim().strip_prefix("ref: ") {
            println!("cargo:rerun-if-changed=.git/{reference}");
        }
    }

    let sha = ["NOESIS_BUILD_SHA", "CI_COMMIT_SHA"]
        .into_iter()
        .filter_map(|name| std::env::var(name).ok())
        .find(|value| valid_sha(value))
        .or_else(|| {
            let output = Command::new("git").args(["rev-parse", "HEAD"]).output().ok()?;
            if !output.status.success() {
                return None;
            }
            let value = String::from_utf8(output.stdout).ok()?;
            let value = value.trim_end_matches(['\r', '\n']);
            valid_sha(value).then(|| value.to_owned())
        })
        .unwrap_or_else(|| "unknown".to_owned());
    if sha != "unknown" {
        println!("cargo:rustc-env=NOESIS_BUILD_SHA={sha}");
    }
    println!("cargo:rustc-env=NOESIS_LIVENESS_MARKER=noesis.liveness.v1{sha}");
}
