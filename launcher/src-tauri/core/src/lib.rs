pub mod authlib;
pub mod java_detect;
pub mod jvm_builder;
pub mod manifest_sync;
pub mod runtime;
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
}
