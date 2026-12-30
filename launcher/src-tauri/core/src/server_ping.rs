use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const DEFAULT_PORT: u16 = 25565;
const DEFAULT_TIMEOUT_MS: u64 = 3000;
const HANDSHAKE_PROTOCOL_VERSION: i32 = 767;
const MAX_PACKET_LEN: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerPingResult {
    pub address: String,
    pub online: bool,
    pub latency_ms: Option<u64>,
    pub motd: String,
    pub version_name: Option<String>,
    pub protocol: Option<i64>,
    pub players_online: Option<i64>,
    pub players_max: Option<i64>,
    pub sample_players: Vec<String>,
    pub favicon: Option<String>,
    pub error: Option<String>,
}

/// Parses `host`, `host:port`, `[ipv6]`, or `[ipv6]:port` into `(host, port)`.
pub fn parse_server_address(raw: &str) -> Result<(String, u16), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("服务器地址不能为空".to_string());
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err(format!("服务器地址包含空白字符: {trimmed}"));
    }

    if let Some(after_open) = trimmed.strip_prefix('[') {
        let (host, tail) = after_open
            .split_once(']')
            .ok_or_else(|| format!("IPv6 地址缺少右括号 ']': {trimmed}"))?;
        if host.is_empty() {
            return Err(format!("IPv6 主机名为空: {trimmed}"));
        }
        if tail.is_empty() {
            return Ok((host.to_string(), DEFAULT_PORT));
        }
        let port_str = tail
            .strip_prefix(':')
            .ok_or_else(|| format!("非法 IPv6 端口格式: {trimmed}"))?;
        let port = parse_port(port_str, trimmed)?;
        return Ok((host.to_string(), port));
    }

    // Bare IPv6 address without brackets (multiple colons) -> use default port.
    if trimmed.matches(':').count() > 1 {
        return Ok((trimmed.to_string(), DEFAULT_PORT));
    }

    if let Some((host, port_str)) = trimmed.split_once(':') {
        if host.is_empty() {
            return Err(format!("服务器主机名为空: {trimmed}"));
        }
        let port = parse_port(port_str, trimmed)?;
        return Ok((host.to_string(), port));
    }

    Ok((trimmed.to_string(), DEFAULT_PORT))
}

fn parse_port(port_str: &str, full: &str) -> Result<u16, String> {
    let port: u16 = port_str
        .parse()
        .map_err(|_| format!("非法端口号 '{port_str}': {full}"))?;
    if port == 0 {
        return Err(format!("端口号必须在 1-65535 之间: {full}"));
    }
    Ok(port)
}

/// Encodes a 32-bit signed integer using Minecraft VarInt (LEB128 7-bit) encoding.
pub fn encode_varint(value: i32, out: &mut Vec<u8>) {
    let mut val = value as u32;
    loop {
        if (val & !0x7f) == 0 {
            out.push(val as u8);
            return;
        }
        out.push(((val & 0x7f) as u8) | 0x80);
        val >>= 7;
    }
}

/// Decodes a Minecraft VarInt (up to 5 bytes) from `reader` without shift overflow.
pub fn read_varint<R: Read>(reader: &mut R) -> Result<i32, String> {
    let mut result = 0u32;
    for num_read in 0..5usize {
        let mut buf = [0u8; 1];
        reader
            .read_exact(&mut buf)
            .map_err(|e| format!("读取 VarInt 失败: {e}"))?;
        let byte = buf[0];
        if num_read == 4 {
            if (byte & 0x80) != 0 {
                return Err("VarInt 超过最大 5 字节限制".to_string());
            }
            if (byte & 0xf0) != 0 {
                return Err("VarInt 第 5 字节超出 32 位范围".to_string());
            }
        }
        let value = (byte & 0x7f) as u32;
        result |= value << (7 * num_read);
        if (byte & 0x80) == 0 {
            return Ok(result as i32);
        }
    }
    Err("VarInt 超过最大 5 字节限制".to_string())
}

/// Strips Minecraft `§` formatting codes (e.g. `§a`, `§l`, `§x§r§r§g§g§b§b`).
pub fn strip_section_codes(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(ch) = chars.next() {
        if ch == '§' {
            let _ = chars.next();
            continue;
        }
        out.push(ch);
    }
    out
}

fn extract_motd_raw(val: &serde_json::Value, out: &mut String) {
    match val {
        serde_json::Value::String(s) => out.push_str(s),
        serde_json::Value::Array(arr) => {
            for item in arr {
                extract_motd_raw(item, out);
            }
        }
        serde_json::Value::Object(map) => {
            if let Some(serde_json::Value::String(text)) = map.get("text") {
                out.push_str(text);
            }
            if let Some(extra) = map.get("extra") {
                extract_motd_raw(extra, out);
            }
        }
        _ => {}
    }
}

/// Recursively parses a Minecraft MOTD (plain string or Chat Component JSON) and strips `§` codes.
pub fn extract_motd_text(val: &serde_json::Value) -> String {
    let mut raw = String::new();
    extract_motd_raw(val, &mut raw);
    strip_section_codes(&raw)
}

fn write_packet<W: Write>(writer: &mut W, packet_id: i32, payload: &[u8]) -> Result<(), String> {
    let mut header = Vec::with_capacity(10);
    encode_varint(packet_id, &mut header);
    let total_len = header.len() + payload.len();
    let mut frame = Vec::with_capacity(total_len + 5);
    encode_varint(total_len as i32, &mut frame);
    frame.extend_from_slice(&header);
    frame.extend_from_slice(payload);
    writer
        .write_all(&frame)
        .map_err(|e| format!("发送 SLP 数据包失败: {e}"))?;
    writer
        .flush()
        .map_err(|e| format!("刷新 SLP 网络缓冲失败: {e}"))
}

fn encode_mc_string(s: &str, out: &mut Vec<u8>) {
    let bytes = s.as_bytes();
    encode_varint(bytes.len() as i32, out);
    out.extend_from_slice(bytes);
}

fn connect_with_timeout(host: &str, port: u16, timeout: Duration) -> Result<TcpStream, String> {
    let addrs = (host, port)
        .to_socket_addrs()
        .map_err(|e| format!("DNS 解析失败 ({host}:{port}): {e}"))?;
    let mut last_err = None;
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, timeout) {
            Ok(stream) => return Ok(stream),
            Err(e) => last_err = Some(e),
        }
    }
    Err(match last_err {
        Some(e) => format!("连接服务器超时或被拒绝 ({host}:{port}): {e}"),
        None => format!("未解析到可用 IP 地址 ({host}:{port})"),
    })
}

fn ping_inner(address: &str, timeout_ms: u64) -> Result<ServerPingResult, String> {
    let (host, port) = parse_server_address(address)?;
    let timeout = Duration::from_millis(if timeout_ms == 0 {
        DEFAULT_TIMEOUT_MS
    } else {
        timeout_ms
    });

    let mut stream = connect_with_timeout(&host, port, timeout)?;
    stream
        .set_read_timeout(Some(timeout))
        .map_err(|e| format!("设置读取超时失败: {e}"))?;
    stream
        .set_write_timeout(Some(timeout))
        .map_err(|e| format!("设置写入超时失败: {e}"))?;
    let _ = stream.set_nodelay(true);

    // 1. Handshake (packet 0x00, next_state = 1 for Status)
    let mut handshake = Vec::with_capacity(host.len() + 16);
    encode_varint(HANDSHAKE_PROTOCOL_VERSION, &mut handshake);
    encode_mc_string(&host, &mut handshake);
    handshake.extend_from_slice(&port.to_be_bytes());
    encode_varint(1, &mut handshake);
    write_packet(&mut stream, 0x00, &handshake)?;

    // 2. Status Request (packet 0x00, empty payload)
    write_packet(&mut stream, 0x00, &[])?;

    // 3. Status Response
    let pkt_len_raw = read_varint(&mut stream)?;
    if pkt_len_raw <= 0 || (pkt_len_raw as usize) > MAX_PACKET_LEN {
        return Err(format!("Status 响应包长度异常: {pkt_len_raw}"));
    }
    let pkt_len = pkt_len_raw as usize;
    let mut pkt_buf = vec![0u8; pkt_len];
    stream
        .read_exact(&mut pkt_buf)
        .map_err(|e| format!("读取 Status 响应数据失败: {e}"))?;

    let mut cursor = std::io::Cursor::new(&pkt_buf);
    let packet_id = read_varint(&mut cursor)?;
    if packet_id != 0x00 {
        return Err(format!("意外的 Status 响应包 ID: {packet_id}"));
    }
    let json_len_raw = read_varint(&mut cursor)?;
    if json_len_raw < 0 || (json_len_raw as usize) > MAX_PACKET_LEN {
        return Err(format!("Status JSON 长度异常: {json_len_raw}"));
    }
    let json_len = json_len_raw as usize;
    let pos = cursor.position() as usize;
    if pos + json_len > pkt_buf.len() {
        return Err("Status JSON 长度超出响应包边界".to_string());
    }
    let json_slice = &pkt_buf[pos..pos + json_len];
    let val: serde_json::Value = serde_json::from_slice(json_slice)
        .map_err(|e| format!("解析 Status JSON 失败: {e}"))?;

    let motd = val
        .get("description")
        .map(extract_motd_text)
        .unwrap_or_default();
    let version_name = val
        .pointer("/version/name")
        .and_then(|v| v.as_str())
        .map(strip_section_codes);
    let protocol = val.pointer("/version/protocol").and_then(|v| v.as_i64());
    let players_online = val.pointer("/players/online").and_then(|v| v.as_i64());
    let players_max = val.pointer("/players/max").and_then(|v| v.as_i64());
    let sample_players = val
        .pointer("/players/sample")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|p| p.get("name").and_then(|n| n.as_str()))
                .map(strip_section_codes)
                .collect()
        })
        .unwrap_or_default();
    let favicon = val
        .get("favicon")
        .and_then(|v| v.as_str())
        .map(ToOwned::to_owned);

    // 4. Ping / Pong for real RTT latency
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64;
    let start = Instant::now();
    let latency_ms = (|| -> Result<u64, String> {
        write_packet(&mut stream, 0x01, &nonce.to_be_bytes())?;
        let pong_len_raw = read_varint(&mut stream)?;
        if pong_len_raw <= 0 || (pong_len_raw as usize) > 64 {
            return Err("Pong 包长度异常".to_string());
        }
        let mut pong_buf = vec![0u8; pong_len_raw as usize];
        stream
            .read_exact(&mut pong_buf)
            .map_err(|e| format!("读取 Pong 失败: {e}"))?;
        let mut pong_cursor = std::io::Cursor::new(&pong_buf);
        let pong_id = read_varint(&mut pong_cursor)?;
        if pong_id != 0x01 {
            return Err("意外的 Pong 包 ID".to_string());
        }
        let mut ts_bytes = [0u8; 8];
        pong_cursor
            .read_exact(&mut ts_bytes)
            .map_err(|e| format!("读取 Pong 时间戳失败: {e}"))?;
        Ok(start.elapsed().as_millis() as u64)
    })()
    .ok();

    Ok(ServerPingResult {
        address: address.trim().to_string(),
        online: true,
        latency_ms,
        motd,
        version_name,
        protocol,
        players_online,
        players_max,
        sample_players,
        favicon,
        error: None,
    })
}

/// Probes a Minecraft server using the Server List Ping (SLP) protocol. Never panics.
pub fn ping_minecraft_server(address: &str, timeout_ms: u64) -> ServerPingResult {
    match ping_inner(address, timeout_ms) {
        Ok(res) => res,
        Err(err) => ServerPingResult {
            address: address.trim().to_string(),
            online: false,
            latency_ms: None,
            motd: String::new(),
            version_name: None,
            protocol: None,
            players_online: None,
            players_max: None,
            sample_players: Vec::new(),
            favicon: None,
            error: Some(err),
        },
    }
}
