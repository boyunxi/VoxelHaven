pub mod authlib;
pub mod java_detect;
pub mod java_install;
pub mod jvm_builder;
pub mod manifest_sync;
pub mod runtime;
pub mod server_ping;
pub mod state;
pub mod yggdrasil;

#[cfg(test)]
mod tests {
    use super::java_detect::parse_java_version_output;
    use super::jvm_builder::{build_launch_command, build_real_args, LaunchSpec};
    use super::manifest_sync::sha256_bytes;
    use super::runtime::{
        maven_coord_to_rel_path, maven_dedup_key, parse_fabric_version, parse_neoforge_version,
        rules_allow_os, OsRule, PreparedRuntime, Rule,
    };
    use super::yggdrasil::{create_offline_profile, offline_uuid};
    use std::path::Path;

    #[test]
    fn offline_uuid_is_deterministic_v3() {
        let u1 = offline_uuid("SteveAdmin");
        let u2 = offline_uuid("SteveAdmin");
        assert_eq!(u1, u2);
        assert_eq!(u1.len(), 32);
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
    fn parse_java_versions_correctly() {
        let j21 = "openjdk version \"21.0.13.1\" 2026-11-17 LTS\nOpenJDK Runtime Environment Temurin-21.0.13.1+2 (build 21.0.13.1+2-LTS)";
        let (major, ver, vendor) = parse_java_version_output(j21).unwrap();
        assert_eq!(major, 21);
        assert_eq!(ver, "21.0.13.1");
        assert_eq!(vendor, "Eclipse Temurin");

        let j8 = "java version \"1.8.0_392\"\nJava(TM) SE Runtime Environment (build 1.8.0_392-b08)";
        let (major8, ver8, vendor8) = parse_java_version_output(j8).unwrap();
        assert_eq!(major8, 8);
        assert_eq!(ver8, "1.8.0_392");
        assert_eq!(vendor8, "Oracle JDK");

        let j27 = "openjdk version \"27.0.1.1\" 2026-11-17\nOpenJDK Runtime Environment (build 27.0.1.1)";
        let (major27, ver27, _) = parse_java_version_output(j27).unwrap();
        assert_eq!(major27, 27);
        assert_eq!(ver27, "27.0.1.1");
    }

    #[test]
    fn maven_coords_and_dedup_keys_work() {
        assert_eq!(
            maven_coord_to_rel_path("org.ow2.asm:asm:9.10.1").unwrap(),
            "org/ow2/asm/asm/9.10.1/asm-9.10.1.jar"
        );
        assert_eq!(
            maven_coord_to_rel_path("org.lwjgl:lwjgl:3.3.3:natives-linux").unwrap(),
            "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3-natives-linux.jar"
        );
        assert_eq!(
            maven_coord_to_rel_path("net.neoforged:srgutils:1.0.0@zip").unwrap(),
            "net/neoforged/srgutils/1.0.0/srgutils-1.0.0.zip"
        );
        assert_eq!(
            maven_dedup_key("com.google.guava:guava:32.1.2-jre"),
            "com.google.guava:guava:"
        );
        assert_eq!(
            maven_dedup_key("org.lwjgl:lwjgl:3.3.3:natives-linux"),
            "org.lwjgl:lwjgl:natives-linux"
        );
    }

    #[test]
    fn rules_filter_os_and_arch() {
        let linux_only = vec![Rule {
            action: "allow".to_string(),
            os: Some(OsRule {
                name: Some("linux".to_string()),
                arch: None,
            }),
            features: None,
        }];
        assert!(rules_allow_os(&linux_only, "linux", "x86_64"));
        assert!(!rules_allow_os(&linux_only, "windows", "x86_64"));

        let deny_osx = vec![
            Rule {
                action: "allow".to_string(),
                os: None,
                features: None,
            },
            Rule {
                action: "disallow".to_string(),
                os: Some(OsRule {
                    name: Some("osx".to_string()),
                    arch: None,
                }),
                features: None,
            },
        ];
        assert!(rules_allow_os(&deny_osx, "linux", "x86_64"));
        assert!(!rules_allow_os(&deny_osx, "osx", "arm64"));

        let x86_only = vec![Rule {
            action: "allow".to_string(),
            os: Some(OsRule {
                name: None,
                arch: Some("x86".to_string()),
            }),
            features: None,
        }];
        assert!(rules_allow_os(&x86_only, "linux", "x86"));
        assert!(!rules_allow_os(&x86_only, "linux", "x86_64"));
    }

    #[test]
    fn parse_loader_version_hints() {
        assert_eq!(
            parse_neoforge_version(Some("NeoForge 21.1.269 + Connector 2.0.0-beta.17")),
            "21.1.269"
        );
        assert_eq!(parse_neoforge_version(Some("21.1.269")), "21.1.269");
        assert_eq!(parse_neoforge_version(None), "21.1.269");
        assert_eq!(parse_fabric_version(Some("0.20.1")), "0.20.1");
        assert_eq!(parse_fabric_version(None), "0.20.1");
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
            prepared_runtime: None,
        });
        assert!(!cmd.runtime_ready);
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
            prepared_runtime: None,
        });
        assert!(cmd.display_command.contains("-Xmx2048M"));
        assert!(!cmd.display_command.contains("-javaagent:"));
        assert!(cmd
            .display_command
            .contains("cpw.mods.bootstraplauncher.BootstrapLauncher"));
        assert!(cmd.display_command.contains("--userType legacy"));
    }

    #[test]
    fn launch_command_supports_real_hybrid_runtime() {
        let mut profile = create_offline_profile("SteveAdmin");
        profile.mode = "yggdrasil".to_string();
        profile.access_token = "super-secret-token".to_string();
        profile.yggdrasil_url = Some("http://127.0.0.1:3800/api/yggdrasil".to_string());

        let rt = PreparedRuntime {
            loader: "hybrid".to_string(),
            minecraft_version: "1.21.1".to_string(),
            version_id: "neoforge-21.1.269".to_string(),
            main_class: "cpw.mods.bootstraplauncher.BootstrapLauncher".to_string(),
            java_executable: "/opt/java21/bin/java".to_string(),
            runtime_dir: "/tmp/rt".to_string(),
            libraries_dir: "/tmp/rt/libraries".to_string(),
            assets_dir: "/tmp/rt/assets".to_string(),
            asset_index_id: "17".to_string(),
            classpath: vec![
                "/tmp/rt/libraries/net/neoforged/neoforge/21.1.269/neoforge-21.1.269-client.jar"
                    .to_string(),
            ],
            vanilla_jvm_args: vec!["-Djava.library.path=${natives_directory}".to_string()],
            loader_jvm_args: vec![
                "-DlibraryDirectory=/tmp/rt/libraries".to_string(),
                "-p".to_string(),
                "/tmp/rt/libraries/cpw/mods/bootstraplauncher/2.0.2/bootstraplauncher-2.0.2.jar"
                    .to_string(),
                "--add-modules".to_string(),
                "ALL-MODULE-PATH".to_string(),
            ],
            loader_game_args: vec![
                "--fml.neoForgeVersion".to_string(),
                "21.1.269".to_string(),
                "--launchTarget".to_string(),
                "forgeclient".to_string(),
            ],
            module_path: vec![
                "/tmp/rt/libraries/cpw/mods/bootstraplauncher/2.0.2/bootstraplauncher-2.0.2.jar"
                    .to_string(),
            ],
            authlib_injector_jar: Some("/tmp/rt/authlib-injector/authlib-injector.jar".to_string()),
            authlib_version: Some("1.2.8".to_string()),
            authlib_cached: true,
            assets_total: 0,
            assets_downloaded: 0,
            libraries_downloaded: 0,
        };

        let cmd = build_launch_command(LaunchSpec {
            loader: "hybrid",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-hybrid"),
            java_executable: None,
            authlib_injector_jar: None,
            memory_mb: 4096,
            server_address: Some("127.0.0.1:25565"),
            profile: &profile,
            prepared_runtime: Some(&rt),
        });

        assert!(cmd.runtime_ready);
        assert_eq!(cmd.classpath_count, 1);
        assert_eq!(cmd.module_path_count, 1);
        assert_eq!(cmd.executable, "/opt/java21/bin/java");
        assert!(cmd.display_command.contains("-p "));
        assert!(cmd.display_command.contains("--add-modules ALL-MODULE-PATH"));
        assert!(cmd
            .display_command
            .contains("-DlibraryDirectory=/tmp/rt/libraries"));
        assert!(cmd.display_command.contains("-cp "));
        assert!(cmd.display_command.contains("--fml.neoForgeVersion 21.1.269"));
        assert!(cmd.display_command.contains("--launchTarget forgeclient"));
        assert!(cmd
            .display_command
            .contains("-javaagent:/tmp/rt/authlib-injector/authlib-injector.jar=http://127.0.0.1:3800/api/yggdrasil"));
        assert!(!cmd.display_command.contains("versions/1.21.1/1.21.1.jar"));
        assert!(!cmd.display_command.contains("super-secret-token"));
        assert!(cmd.display_command.contains("***REDACTED***"));

        let real_args = build_real_args(&cmd, &profile);
        assert!(real_args.contains(&"super-secret-token".to_string()));
        assert!(!real_args.contains(&"***REDACTED***".to_string()));
    }

    #[test]
    fn launch_command_supports_real_fabric_runtime() {
        let profile = create_offline_profile("FabricPlayer");
        let rt = PreparedRuntime {
            loader: "fabric".to_string(),
            minecraft_version: "1.21.1".to_string(),
            version_id: "fabric-loader-0.20.1-1.21.1".to_string(),
            main_class: "net.fabricmc.loader.impl.launch.knot.KnotClient".to_string(),
            java_executable: "/opt/java21/bin/java".to_string(),
            runtime_dir: "/tmp/rt".to_string(),
            libraries_dir: "/tmp/rt/libraries".to_string(),
            assets_dir: "/tmp/rt/assets".to_string(),
            asset_index_id: "17".to_string(),
            classpath: vec![
                "/tmp/rt/libraries/net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar"
                    .to_string(),
                "/tmp/rt/versions/1.21.1/1.21.1.jar".to_string(),
            ],
            vanilla_jvm_args: vec!["-Djava.library.path=${natives_directory}".to_string()],
            loader_jvm_args: vec!["-DFabricMcEmu= net.minecraft.client.main.Main ".to_string()],
            loader_game_args: vec![],
            module_path: vec![],
            authlib_injector_jar: None,
            authlib_version: None,
            authlib_cached: false,
            assets_total: 0,
            assets_downloaded: 0,
            libraries_downloaded: 0,
        };

        let cmd = build_launch_command(LaunchSpec {
            loader: "fabric",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh-fabric"),
            java_executable: None,
            authlib_injector_jar: None,
            memory_mb: 3072,
            server_address: None,
            profile: &profile,
            prepared_runtime: Some(&rt),
        });

        assert!(cmd.runtime_ready);
        assert_eq!(cmd.module_path_count, 0);
        assert!(cmd
            .display_command
            .contains("/tmp/rt/versions/1.21.1/1.21.1.jar"));
        assert!(cmd
            .display_command
            .contains("net.fabricmc.loader.impl.launch.knot.KnotClient"));
        assert!(cmd.display_command.contains("-DFabricMcEmu="));
        assert!(!cmd.args.contains(&"-p".to_string()));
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

    #[test]
    fn state_patch_clears_and_preserves_java_path_across_save_reload() {
        use super::state::{
            apply_state_patch, load_state_from, save_state_to, LauncherState, LauncherStatePatch,
        };
        let dir = std::env::temp_dir().join(format!("vh-state-patch-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state_file = dir.join("launcher-state.json");

        let mut state = LauncherState::default();
        let set_patch: LauncherStatePatch =
            serde_json::from_str(r#"{"javaPath":"/opt/jdk21/bin/java"}"#).unwrap();
        apply_state_patch(&mut state, set_patch);
        save_state_to(&state_file, &state).unwrap();

        let mut reloaded = load_state_from(&state_file);
        assert_eq!(reloaded.java_path.as_deref(), Some("/opt/jdk21/bin/java"));

        // Omitting javaPath must preserve the existing override.
        let omitted_patch: LauncherStatePatch = serde_json::from_str(r#"{"memoryMb":6144}"#).unwrap();
        assert_eq!(omitted_patch.java_path, None);
        apply_state_patch(&mut reloaded, omitted_patch);
        save_state_to(&state_file, &reloaded).unwrap();
        let reloaded_again = load_state_from(&state_file);
        assert_eq!(reloaded_again.memory_mb, 6144);
        assert_eq!(
            reloaded_again.java_path.as_deref(),
            Some("/opt/jdk21/bin/java")
        );

        // Explicit null must clear the saved override.
        let clear_patch: LauncherStatePatch = serde_json::from_str(r#"{"javaPath":null}"#).unwrap();
        assert_eq!(clear_patch.java_path, Some(None));
        let mut to_clear = reloaded_again;
        apply_state_patch(&mut to_clear, clear_patch);
        save_state_to(&state_file, &to_clear).unwrap();
        let cleared = load_state_from(&state_file);
        assert_eq!(cleared.java_path, None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn display_command_quotes_empty_spaces_and_dollar_signs() {
        use super::jvm_builder::{quote_posix_arg, quote_windows_arg};
        assert_eq!(quote_posix_arg(""), "''");
        assert_eq!(quote_posix_arg("hello world"), "'hello world'");
        assert_eq!(quote_posix_arg("$HOME/test"), "'$HOME/test'");
        assert_eq!(quote_posix_arg("a'b"), "'a'\\''b'");
        assert_eq!(quote_windows_arg(""), "\"\"");
        assert_eq!(quote_windows_arg("hello world"), "\"hello world\"");
        assert_eq!(quote_windows_arg("a\"b\\"), "\"a\\\"b\\\\\"");

        let profile = create_offline_profile("User $1");
        let cmd = build_launch_command(LaunchSpec {
            loader: "fabric",
            minecraft_version: "1.21.1",
            instance_dir: Path::new("/tmp/vh space/$dir"),
            java_executable: Some("/opt/my java/bin/java"),
            authlib_injector_jar: None,
            memory_mb: 2048,
            server_address: None,
            profile: &profile,
            prepared_runtime: None,
        });
        assert!(!cmd.args.iter().any(|a| a.is_empty()));
        assert!(cmd.display_command.contains("'/opt/my java/bin/java'"));
        assert!(cmd.display_command.contains("'User $1'"));
        assert!(cmd.display_command.contains("'/tmp/vh space/$dir'"));
    }

    #[test]
    fn replace_file_via_backup_overwrites_corrupted_existing_file() {
        use super::state::replace_file_via_backup;
        let dir = std::env::temp_dir().join(format!("vh-replace-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let dest = dir.join("lib.jar");
        let tmp = dir.join(".lib.jar.tmp");
        std::fs::write(&dest, b"corrupted").unwrap();
        std::fs::write(&tmp, b"valid-new-bytes").unwrap();

        replace_file_via_backup(&tmp, &dest).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"valid-new-bytes");
        assert!(!tmp.exists());
        assert!(!dir.join(".lib.jar.bak.tmp").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_hex_digest_validates_neoforge_checksums() {
        use super::runtime::parse_hex_digest;
        let valid_sha256 = "055ACC0E97AB089923F47359A3D1395E11A5E571FE152ACE0AF1F27745D3696C  installer.jar\n";
        assert_eq!(
            parse_hex_digest(valid_sha256, 64).as_deref(),
            Some("055acc0e97ab089923f47359a3d1395e11a5e571fe152ace0af1f27745d3696c")
        );
        let valid_sha1 = "39b3e7c8218de489a460a7a2bd9f0709aa3146cf";
        assert_eq!(parse_hex_digest(valid_sha1, 40).as_deref(), Some(valid_sha1));
        assert!(parse_hex_digest("<html>404</html>", 64).is_none());
        assert!(parse_hex_digest("zzzb3e7c8218de489a460a7a2bd9f0709aa3146cf", 40).is_none());
        assert!(parse_hex_digest("abcd", 64).is_none());
    }

    #[test]
    fn default_state_enables_auto_connect_and_parses_cosmetics() {
        use super::state::LauncherState;
        use super::yggdrasil::{AuthProfile, CosmeticsCatalog};

        let def = LauncherState::default();
        assert!(def.auto_connect);

        let prof: AuthProfile = serde_json::from_str(
            r#"{
              "mode":"yggdrasil",
              "username":"vh_12345678",
              "uuid":"abc",
              "accessToken":"tok",
              "displayName":"星辰旅人",
              "title":"初来乍到",
              "starCoins":150,
              "ownedCosmetics":["starlight_cape"],
              "equippedCapeId":"starlight_cape"
            }"#,
        )
        .unwrap();
        assert_eq!(prof.display_name.as_deref(), Some("星辰旅人"));
        assert_eq!(prof.star_coins, 150);
        assert_eq!(prof.equipped_cape_id.as_deref(), Some("starlight_cape"));

        let catalog: CosmeticsCatalog = serde_json::from_str(
            r##"{
              "capes":[{"id":"starlight_cape","type":"cape","name":"星辉旅人披风","description":"d","price":50,"previewColor":"#1b2848","accentColor":"#4ad7df","textureUrl":"http://127.0.0.1:3800/textures/a.png"}],
              "trails":[],
              "titles":[]
            }"##,
        )
        .unwrap();
        assert_eq!(catalog.capes.len(), 1);
        assert_eq!(catalog.capes[0].price, 50);
    }

    #[test]
    fn default_state_uses_manifest_default_server_address_for_auto_connect() {
        use super::state::{resolve_effective_server_address, LauncherState};

        let mut state = LauncherState::default();
        assert!(state.auto_connect);
        assert_eq!(state.server_address, "");
        assert_eq!(
            resolve_effective_server_address(&state, "play.voxelhaven.gg:25565"),
            Some("play.voxelhaven.gg:25565")
        );

        state.server_address = "custom.host:25577".to_string();
        assert_eq!(
            resolve_effective_server_address(&state, "play.voxelhaven.gg:25565"),
            Some("custom.host:25577")
        );

        state.auto_connect = false;
        assert_eq!(
            resolve_effective_server_address(&state, "play.voxelhaven.gg:25565"),
            None
        );
    }

    #[test]
    fn panel_origin_mismatch_blocks_token_leak_and_clears_stale_session() {
        use super::state::{apply_state_patch, LauncherState, LauncherStatePatch};
        use super::yggdrasil::{ensure_profile_matches_panel, origins_match, AuthProfile};

        assert!(origins_match(
            "http://127.0.0.1:3800",
            "http://127.0.0.1:3800/api/yggdrasil"
        ));
        assert!(origins_match(
            "https://panel.example",
            "https://panel.example:443/api/yggdrasil"
        ));
        assert!(!origins_match(
            "http://127.0.0.1:3800",
            "http://127.0.0.1:3900/api/yggdrasil"
        ));
        assert!(!origins_match(
            "http://127.0.0.1:3800",
            "http://evil.example:3800/api/yggdrasil"
        ));

        let base = LauncherState::default();
        let mut state = LauncherState {
            panel_url: "http://127.0.0.1:3800".to_string(),
            profile: AuthProfile {
                mode: "yggdrasil".to_string(),
                access_token: "secret-token-A".to_string(),
                yggdrasil_url: Some("http://127.0.0.1:3800/api/yggdrasil".to_string()),
                ..base.profile
            },
            ..base
        };

        assert!(ensure_profile_matches_panel("http://127.0.0.1:3800", &state.profile).is_ok());
        assert!(ensure_profile_matches_panel("http://127.0.0.1:3900", &state.profile).is_err());
        assert!(ensure_profile_matches_panel("http://evil.example:3800", &state.profile).is_err());

        // Switching panel_url in state patch must clear stale Yggdrasil session.
        let patch: LauncherStatePatch =
            serde_json::from_str(r#"{"panelUrl":"http://other.example:3800"}"#).unwrap();
        apply_state_patch(&mut state, patch);
        assert_eq!(state.panel_url, "http://other.example:3800");
        assert_eq!(state.profile.mode, "offline");
        assert_eq!(state.profile.access_token, "0");
        assert_eq!(state.profile.yggdrasil_url, None);
    }

    #[test]
    fn java_install_target_mapping() {
        use super::java_install::map_target_to_adoptium;
        assert_eq!(map_target_to_adoptium("linux", "x86_64").unwrap(), ("linux", "x64"));
        assert_eq!(map_target_to_adoptium("linux", "aarch64").unwrap(), ("linux", "aarch64"));
        assert_eq!(map_target_to_adoptium("macos", "x86_64").unwrap(), ("mac", "x64"));
        assert_eq!(map_target_to_adoptium("macos", "aarch64").unwrap(), ("mac", "aarch64"));
        assert_eq!(map_target_to_adoptium("windows", "x86_64").unwrap(), ("windows", "x64"));
        assert_eq!(map_target_to_adoptium("windows", "aarch64").unwrap(), ("windows", "aarch64"));
        assert!(map_target_to_adoptium("freebsd", "x86_64").is_err());
        assert!(map_target_to_adoptium("linux", "riscv64").is_err());
    }

    #[test]
    fn server_ping_varint_address_and_motd_helpers() {
        use super::server_ping::{
            encode_varint, extract_motd_text, parse_server_address, read_varint,
            strip_section_codes,
        };
        use std::io::Cursor;

        for val in [0, 1, 127, 128, 255, 767, 25565, 2097151, -1] {
            let mut buf = Vec::new();
            encode_varint(val, &mut buf);
            let mut cur = Cursor::new(buf);
            assert_eq!(read_varint(&mut cur).unwrap(), val);
        }

        assert_eq!(
            parse_server_address("play.voxelhaven.gg").unwrap(),
            ("play.voxelhaven.gg".to_string(), 25565)
        );
        assert_eq!(
            parse_server_address("127.0.0.1:25577").unwrap(),
            ("127.0.0.1".to_string(), 25577)
        );
        assert_eq!(
            parse_server_address("[::1]:25588").unwrap(),
            ("::1".to_string(), 25588)
        );
        assert_eq!(
            parse_server_address("[2001:db8::1]").unwrap(),
            ("2001:db8::1".to_string(), 25565)
        );
        assert!(parse_server_address("").is_err());
        assert!(parse_server_address("host:0").is_err());
        assert!(parse_server_address("host:99999").is_err());
        assert!(parse_server_address("host name:25565").is_err());

        assert_eq!(strip_section_codes("§a§lVoxel§r§bHaven"), "VoxelHaven");
        let motd_obj = serde_json::json!({
            "text": "§6Welcome ",
            "extra": [
                { "text": "to ", "color": "white" },
                { "text": "§bVoxelHaven", "extra": [" §71.21.1"] }
            ]
        });
        assert_eq!(extract_motd_text(&motd_obj), "Welcome to VoxelHaven 1.21.1");
        assert_eq!(
            extract_motd_text(&serde_json::json!("§ePlain MOTD")),
            "Plain MOTD"
        );
    }

    #[test]
    fn server_ping_mock_tcp_roundtrip() {
        use super::server_ping::{encode_varint, ping_minecraft_server, read_varint};
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::thread;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();

        let handle = thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            // Handshake packet
            let hs_len = read_varint(&mut sock).unwrap() as usize;
            let mut hs_buf = vec![0u8; hs_len];
            sock.read_exact(&mut hs_buf).unwrap();
            // Status request packet
            let req_len = read_varint(&mut sock).unwrap() as usize;
            let mut req_buf = vec![0u8; req_len];
            sock.read_exact(&mut req_buf).unwrap();

            // Send status response
            let status_json = serde_json::json!({
                "version": { "name": "NeoForge 1.21.1", "protocol": 767 },
                "players": {
                    "max": 50,
                    "online": 3,
                    "sample": [{ "name": "§aSteve", "id": "0" }, { "name": "Alex", "id": "1" }]
                },
                "description": {
                    "text": "§bVoxelHaven ",
                    "extra": [{ "text": "Test Server" }]
                },
                "favicon": "data:image/png;base64,AAAA"
            })
            .to_string();
            let mut payload = Vec::new();
            encode_varint(0x00, &mut payload);
            encode_varint(status_json.len() as i32, &mut payload);
            payload.extend_from_slice(status_json.as_bytes());
            let mut frame = Vec::new();
            encode_varint(payload.len() as i32, &mut frame);
            frame.extend_from_slice(&payload);
            sock.write_all(&frame).unwrap();
            sock.flush().unwrap();

            // Read Ping packet & echo Pong
            let ping_len = read_varint(&mut sock).unwrap() as usize;
            let mut ping_buf = vec![0u8; ping_len];
            sock.read_exact(&mut ping_buf).unwrap();
            let mut pong_frame = Vec::new();
            encode_varint(ping_buf.len() as i32, &mut pong_frame);
            pong_frame.extend_from_slice(&ping_buf);
            sock.write_all(&pong_frame).unwrap();
            sock.flush().unwrap();
        });

        let res = ping_minecraft_server(&addr.to_string(), 3000);
        handle.join().unwrap();

        assert!(res.online, "expected online, got error: {:?}", res.error);
        assert!(res.latency_ms.is_some());
        assert_eq!(res.motd, "VoxelHaven Test Server");
        assert_eq!(res.version_name.as_deref(), Some("NeoForge 1.21.1"));
        assert_eq!(res.protocol, Some(767));
        assert_eq!(res.players_online, Some(3));
        assert_eq!(res.players_max, Some(50));
        assert_eq!(res.sample_players, vec!["Steve".to_string(), "Alex".to_string()]);
        assert_eq!(res.favicon.as_deref(), Some("data:image/png;base64,AAAA"));
        assert!(res.error.is_none());
    }

    #[test]
    fn yggdrasil_base64_and_skin_png_validation() {
        use super::yggdrasil::{base64_decode, base64_encode, validate_skin_png_bytes};

        // RFC 4648 standard vectors
        let vectors = [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="),
            ("foobar", "Zm9vYmFy"),
        ];
        for (plain, encoded) in vectors {
            assert_eq!(base64_encode(plain.as_bytes()), encoded);
            assert_eq!(base64_decode(encoded).unwrap(), plain.as_bytes());
        }
        let binary: Vec<u8> = (0u8..=255).collect();
        let enc = base64_encode(&binary);
        assert_eq!(base64_decode(&enc).unwrap(), binary);
        assert!(base64_decode("abc").is_err());
        assert!(base64_decode("a=b=").is_err());

        let make_png = |w: u32, h: u32| -> Vec<u8> {
            let mut b = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
            b.extend_from_slice(&13u32.to_be_bytes());
            b.extend_from_slice(b"IHDR");
            b.extend_from_slice(&w.to_be_bytes());
            b.extend_from_slice(&h.to_be_bytes());
            b.extend_from_slice(&[8, 6, 0, 0, 0]);
            b
        };
        assert_eq!(validate_skin_png_bytes(&make_png(64, 64)).unwrap(), (64, 64));
        assert_eq!(validate_skin_png_bytes(&make_png(64, 32)).unwrap(), (64, 32));
        assert_eq!(validate_skin_png_bytes(&make_png(128, 128)).unwrap(), (128, 128));
        assert!(validate_skin_png_bytes(&make_png(32, 32)).is_err());
        assert!(validate_skin_png_bytes(&make_png(256, 256)).is_err());
        assert!(validate_skin_png_bytes(b"not a png at all 12345678").is_err());
        assert!(validate_skin_png_bytes(&[0x89, b'P', b'N', b'G']).is_err());
    }

    #[test]
    fn saved_servers_persistence_and_dedup() {
        use super::state::{
            apply_state_patch, load_state_from, save_state_to, LauncherState, LauncherStatePatch,
            SavedServer,
        };

        let dir = std::env::temp_dir().join(format!("vh-saved-servers-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state_file = dir.join("launcher-state.json");

        let mut state = LauncherState::default();
        let patch = LauncherStatePatch {
            saved_servers: Some(vec![
                SavedServer {
                    id: "main".to_string(),
                    name: "主服".to_string(),
                    address: "Play.VoxelHaven.GG:25565".to_string(),
                    loader: Some("hybrid".to_string()),
                },
                SavedServer {
                    id: "dup".to_string(),
                    name: "重复".to_string(),
                    address: "play.voxelhaven.gg:25565".to_string(),
                    loader: None,
                },
                SavedServer {
                    id: "empty".to_string(),
                    name: "空地址".to_string(),
                    address: "   ".to_string(),
                    loader: None,
                },
                SavedServer {
                    id: "dev".to_string(),
                    name: "测试服".to_string(),
                    address: "127.0.0.1:25565".to_string(),
                    loader: Some("fabric".to_string()),
                },
            ]),
            ..LauncherStatePatch::default()
        };
        apply_state_patch(&mut state, patch);
        assert_eq!(state.saved_servers.len(), 2);
        assert_eq!(state.saved_servers[0].id, "main");
        assert_eq!(state.saved_servers[1].id, "dev");

        save_state_to(&state_file, &state).unwrap();
        let reloaded = load_state_from(&state_file);
        assert_eq!(reloaded.saved_servers, state.saved_servers);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn manifest_extras_deserialization_backwards_compat() {
        use super::manifest_sync::DistributionManifest;

        // Legacy manifest without `extras` must still deserialize cleanly.
        let legacy: DistributionManifest = serde_json::from_str(
            r#"{
              "loader":"hybrid",
              "minecraftVersion":"1.21.1",
              "loaderVersion":"21.1.269",
              "manifestVersion":"1.0.0",
              "defaultServerAddress":"127.0.0.1:25565",
              "yggdrasilUrl":"http://127.0.0.1:3800/api/yggdrasil",
              "serverName":"VoxelHaven",
              "updatedAt":"2026-01-01T00:00:00Z",
              "mods":[]
            }"#,
        )
        .unwrap();
        assert!(legacy.extras.is_empty());

        let with_extras: DistributionManifest = serde_json::from_str(
            r#"{
              "loader":"hybrid",
              "minecraftVersion":"1.21.1",
              "loaderVersion":"21.1.269",
              "manifestVersion":"1.1.0",
              "defaultServerAddress":"127.0.0.1:25565",
              "yggdrasilUrl":"http://127.0.0.1:3800/api/yggdrasil",
              "serverName":"VoxelHaven",
              "updatedAt":"2026-01-01T00:00:00Z",
              "mods":[],
              "extras":[{
                "id":"rp-ui",
                "name":"VoxelHaven UI Pack",
                "fileName":"vh-ui.zip",
                "targetDir":"resourcepacks",
                "size":1234,
                "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                "required":true,
                "enabled":true,
                "overwriteExisting":false,
                "description":"UI 资源包",
                "downloadUrl":"http://127.0.0.1:3800/extras/vh-ui.zip"
              }]
            }"#,
        )
        .unwrap();
        assert_eq!(with_extras.extras.len(), 1);
        assert_eq!(with_extras.extras[0].target_dir, "resourcepacks");
        assert!(!with_extras.extras[0].overwrite_existing);
    }

    #[test]
    fn read_varint_rejects_overflow_and_malicious_slp_never_panics() {
        use super::server_ping::{encode_varint, ping_minecraft_server, read_varint};
        use std::io::{Cursor, Write};
        use std::net::TcpListener;

        for val in [0, 127, 128, 767, i32::MAX, i32::MIN, -1] {
            let mut buf = Vec::new();
            encode_varint(val, &mut buf);
            let mut cur = Cursor::new(&buf);
            assert_eq!(read_varint(&mut cur).unwrap(), val);
        }

        // 5-byte invalid values where the upper 4 bits exceed i32 range.
        assert!(read_varint(&mut Cursor::new(&[0x80, 0x80, 0x80, 0x80, 0x10])).is_err());
        assert!(read_varint(&mut Cursor::new(&[0xff, 0xff, 0xff, 0xff, 0x7f])).is_err());
        // 6 continuation bytes must return Err without shift overflow panic.
        assert!(read_varint(&mut Cursor::new(&[0x80, 0x80, 0x80, 0x80, 0x80, 0x80])).is_err());

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap().to_string();
        let handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let _ = stream.write_all(&[0x80, 0x80, 0x80, 0x80, 0x80, 0x80]);
                let _ = stream.flush();
            }
        });

        let res = ping_minecraft_server(&addr, 1500);
        handle.join().unwrap();
        assert!(!res.online);
        assert!(res.error.is_some());
    }

    #[test]
    fn skipped_local_resourcepack_is_not_deleted_when_removed_from_server() {
        use super::manifest_sync::{sha256_bytes, sync_instance};
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::{Arc, Mutex};

        let managed_bytes = b"PK\x03\x04managed-pack-content".to_vec();
        let managed_sha = sha256_bytes(&managed_bytes);
        let keep_bytes = b"player-local-pack".to_vec();
        let keep_server_bytes = b"PK\x03\x04server-keep-pack".to_vec();
        let keep_server_sha = sha256_bytes(&keep_server_bytes);

        let dir = std::env::temp_dir().join(format!("vh-extras-skip-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let rp_dir = dir.join("resourcepacks");
        std::fs::create_dir_all(&rp_dir).unwrap();
        std::fs::write(rp_dir.join("keepme.zip"), &keep_bytes).unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base_url = format!("http://{}", listener.local_addr().unwrap());

        let phase1_manifest = serde_json::json!({
            "loader": "hybrid",
            "minecraftVersion": "1.21.1",
            "loaderVersion": "21.1.269",
            "manifestVersion": "1.0.0",
            "defaultServerAddress": "127.0.0.1:25565",
            "yggdrasilUrl": format!("{base_url}/api/yggdrasil"),
            "serverName": "VoxelHaven Test",
            "updatedAt": "2026-12-30T00:00:00Z",
            "mods": [],
            "extras": [
                {
                    "id": "keep-id",
                    "name": "KeepMe",
                    "fileName": "keepme.zip",
                    "targetDir": "resourcepacks",
                    "size": keep_server_bytes.len(),
                    "sha256": keep_server_sha,
                    "required": false,
                    "enabled": true,
                    "overwriteExisting": false,
                    "description": "must not overwrite or claim local file",
                    "downloadUrl": format!("{base_url}/files/keepme.zip")
                },
                {
                    "id": "managed-id",
                    "name": "Managed",
                    "fileName": "managed.zip",
                    "targetDir": "resourcepacks",
                    "size": managed_bytes.len(),
                    "sha256": managed_sha,
                    "required": false,
                    "enabled": true,
                    "overwriteExisting": true,
                    "description": "managed pack",
                    "downloadUrl": format!("{base_url}/files/managed.zip")
                }
            ]
        })
        .to_string();

        let phase2_manifest = serde_json::json!({
            "loader": "hybrid",
            "minecraftVersion": "1.21.1",
            "loaderVersion": "21.1.269",
            "manifestVersion": "1.0.1",
            "defaultServerAddress": "127.0.0.1:25565",
            "yggdrasilUrl": format!("{base_url}/api/yggdrasil"),
            "serverName": "VoxelHaven Test",
            "updatedAt": "2026-12-30T00:01:00Z",
            "mods": [],
            "extras": []
        })
        .to_string();

        let current_manifest = Arc::new(Mutex::new(phase1_manifest));
        let manifest_srv = Arc::clone(&current_manifest);
        let managed_srv = managed_bytes.clone();
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let stop_srv = Arc::clone(&stop);

        let server = std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                if stop_srv.load(std::sync::atomic::Ordering::SeqCst) {
                    break;
                }
                let mut stream = stream;
                let mut req_buf = [0u8; 1024];
                let n = stream.read(&mut req_buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&req_buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                let (content_type, body): (&str, Vec<u8>) =
                    if first_line.starts_with("GET /api/distribution/manifest/") {
                        (
                            "application/json",
                            manifest_srv.lock().unwrap().as_bytes().to_vec(),
                        )
                    } else if first_line.starts_with("GET /files/managed.zip") {
                        ("application/octet-stream", managed_srv.clone())
                    } else {
                        ("text/plain", b"not found".to_vec())
                    };
                let status = if content_type == "text/plain" {
                    "404 Not Found"
                } else {
                    "200 OK"
                };
                let header = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&body);
                let _ = stream.flush();
            }
        });

        let (_, report1) = sync_instance(&base_url, "hybrid", &dir, None).unwrap();
        assert_eq!(report1.extras_skipped, vec!["resourcepacks/keepme.zip"]);
        assert_eq!(report1.extras_downloaded, vec!["resourcepacks/managed.zip"]);
        assert_eq!(std::fs::read(rp_dir.join("keepme.zip")).unwrap(), keep_bytes);
        let managed_list: Vec<String> =
            serde_json::from_str(&std::fs::read_to_string(dir.join(".vh-managed-extras.json")).unwrap())
                .unwrap();
        assert_eq!(managed_list, vec!["resourcepacks/managed.zip"]);

        // Server removes both extras; only the launcher-managed pack may be deleted.
        *current_manifest.lock().unwrap() = phase2_manifest;
        let (_, report2) = sync_instance(&base_url, "hybrid", &dir, None).unwrap();
        assert_eq!(report2.extras_removed, vec!["resourcepacks/managed.zip"]);
        assert!(!rp_dir.join("managed.zip").exists());
        assert!(rp_dir.join("keepme.zip").exists());
        assert_eq!(std::fs::read(rp_dir.join("keepme.zip")).unwrap(), keep_bytes);

        stop.store(true, std::sync::atomic::Ordering::SeqCst);
        let _ = std::net::TcpStream::connect(base_url.trim_start_matches("http://"));
        let _ = server.join();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn saved_servers_and_address_persist_atomically_in_one_patch() {
        use super::state::{
            apply_state_patch, load_state_from, save_state_to, LauncherState, LauncherStatePatch,
            SavedServer,
        };

        let dir = std::env::temp_dir().join(format!("vh-atomic-server-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state_file = dir.join("launcher-state.json");

        let mut state = LauncherState::default();
        let patch = LauncherStatePatch {
            server_address: Some("creative.local:25570".to_string()),
            saved_servers: Some(vec![SavedServer {
                id: "creative".to_string(),
                name: "创造服".to_string(),
                address: "creative.local:25570".to_string(),
                loader: Some("hybrid".to_string()),
            }]),
            ..LauncherStatePatch::default()
        };
        apply_state_patch(&mut state, patch);
        save_state_to(&state_file, &state).unwrap();

        let reloaded = load_state_from(&state_file);
        assert_eq!(reloaded.server_address, "creative.local:25570");
        assert_eq!(reloaded.saved_servers.len(), 1);
        assert_eq!(reloaded.saved_servers[0].name, "创造服");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
