use zed_extension_api::{self as zed, Result};

struct BladeLinksExtension;

impl zed::Extension for BladeLinksExtension {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        _language_server_id: &zed::LanguageServerId,
        _worktree: &zed::Worktree,
    ) -> Result<zed::Command> {
        const SERVER_JS: &str = include_str!("../server/server.js");
        let server_path = std::env::current_dir()
            .map_err(|e| e.to_string())?
            .join("blade-links-server.js");
        let needs_write = std::fs::read_to_string(&server_path)
            .map(|existing| existing != SERVER_JS)
            .unwrap_or(true);
        if needs_write {
            std::fs::write(&server_path, SERVER_JS).map_err(|e| e.to_string())?;
        }

        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args: vec![server_path.to_string_lossy().to_string()],
            env: Default::default(),
        })
    }
}

zed::register_extension!(BladeLinksExtension);
