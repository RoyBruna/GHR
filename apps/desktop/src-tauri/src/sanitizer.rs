const SENSITIVE_KEYS: &[&str] = &[
    "password",
    "accesstoken",
    "refreshtoken",
    "authorization",
    "cookie",
    "documentnumber",
    "csrftoken",
];

pub fn redact_sensitive(input: &str) -> String {
    let mut output = input.to_string();
    for key in SENSITIVE_KEYS {
        let lower = output.to_lowercase();
        if let Some(idx) = lower.find(key) {
            let safe_prefix = &output[..idx];
            output = format!("{safe_prefix}{key}=[REDACTED]");
        }
    }
    if output.to_lowercase().contains("bearer ") {
        return "Bearer [REDACTED]".to_string();
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_tokens_and_passwords() {
        assert_eq!(redact_sensitive("Bearer abcdef123456"), "Bearer [REDACTED]");
        let scrubbed = redact_sensitive("error with password=SuperSecret123!");
        assert!(!scrubbed.contains("SuperSecret123"));
        assert!(scrubbed.contains("[REDACTED]"));
    }
}
