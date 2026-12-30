pub mod jvm_builder;
pub mod manifest_sync;
pub mod state;
pub mod yggdrasil;

#[cfg(test)]
mod tests {
    use super::jvm_builder::{build_launch_command, LaunchSpec};
    use super::manifest_sync::sha256_bytes;
    use super::yggdrasil::{create_offline_profile, offline_uuid};
    use std::path::Path;

    #[test]
    fn offline_uuid_is_deterministic_v3() {
        let u1 = offline_uuid("SteveAdmin");
        let u2 = offline_uuid("SteveAdmin");
        assert_eq!(u1, u2);
        assert_eq!(u1.len(), 32);
        // Version nibble (index 12) must be '3'
        assert_eq!(&u1[12..13], "3");
    }

    #[test]
    fn sha256_matches_known_vector() {
        assert_eq!(
            sha256_bytes(b"voxelhaven"),
            "e97a85aecf4778eb32b7d8bf07532759f8a9cfb9858a8ffbf9aded0b3f86afd7"
        );
    }

    #[test]
    fn launch_command_supports_fabric_yggdrasil() {
        let mut profile = create_offline_profile("SteveAdmin");
        profile.mode = "yggdrasil".to_string();
        profile.access_token = "secret".to_string();
        profile.yggdrasil_url = Some("http://127.0.0.1:3800/api/yggdrasil".to_string());

        let cmd = build_launch_command(LaunchSpec {
            loader: "fabric",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-fabric"),
            java_executable: None,
            authlib_injector_jar: Some("/tmp/authlib-injector.jar"),
            memory_mb: 4096,
            server_address: Some("127.0.0.1:25565"),
            profile: &profile,
        });
        assert!(cmd.display_command.contains("-Xmx4096M"));
        assert!(cmd
            .display_command
            .contains("-javaagent:/tmp/authlib-injector.jar=http://127.0.0.1:3800/api/yggdrasil"));
        assert!(cmd
            .display_command
            .contains("net.fabricmc.loader.impl.launch.knot.KnotClient"));
        assert!(cmd
            .display_command
            .contains("--quickPlayMultiplayer 127.0.0.1:25565"));
        assert!(!cmd.display_command.contains("secret"));
    }

    #[test]
    fn launch_command_supports_neoforge_offline() {
        let profile = create_offline_profile("Player1");
        let cmd = build_launch_command(LaunchSpec {
            loader: "neoforge",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-nf"),
            java_executable: None,
            authlib_injector_jar: None,
            memory_mb: 2048,
            server_address: Some("play.voxelhaven.local:25565"),
            profile: &profile,
        });
        assert!(cmd.display_command.contains("-Xmx2048M"));
        assert!(!cmd.display_command.contains("-javaagent:"));
        assert!(cmd
            .display_command
            .contains("cpw.mods.bootstraplauncher.BootstrapLauncher"));
        assert!(cmd.display_command.contains("--userType legacy"));
    }

    #[test]
    fn launch_command_supports_hybrid_yggdrasil() {
        let mut profile = create_offline_profile("SteveAdmin");
        profile.mode = "yggdrasil".to_string();
        profile.access_token = "secret-hybrid".to_string();
        profile.yggdrasil_url = Some("http://127.0.0.1:3800/api/yggdrasil".to_string());

        let cmd = build_launch_command(LaunchSpec {
            loader: "HYBRID",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-hybrid"),
            java_executable: None,
            authlib_injector_jar: Some("/tmp/authlib-injector.jar"),
            memory_mb: 4096,
            server_address: Some("127.0.0.1:25565"),
            profile: &profile,
        });
        assert!(cmd
            .display_command
            .contains("cpw.mods.bootstraplauncher.BootstrapLauncher"));
        assert!(cmd.display_command.contains("VoxelHaven-hybrid-1.21.1"));
        assert!(cmd
            .display_command
            .contains("-javaagent:/tmp/authlib-injector.jar=http://127.0.0.1:3800/api/yggdrasil"));
        assert!(!cmd.display_command.contains("secret-hybrid"));
    }

    #[test]
    fn validate_safe_filename_blocks_path_traversal() {
        use super::manifest_sync::validate_safe_filename;
        assert!(validate_safe_filename("connector-2.0.0-beta.17+1.21.1-full.jar").is_ok());
        assert!(validate_safe_filename("../evil.jar").is_err());
        assert!(validate_safe_filename("/etc/passwd").is_err());
        assert!(validate_safe_filename("sub/mod.jar").is_err());
        assert!(validate_safe_filename("..").is_err());
        assert!(validate_safe_filename("").is_err());
    }
}
