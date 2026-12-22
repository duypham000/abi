use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::thread::JoinHandle;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SttCapabilities {
    pub native_capture: bool,
    pub platform: String,
    pub sources: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SttAudioDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SttWindowTarget {
    pub hwnd: u64,
    pub pid: u32,
    pub root_pid: u32,
    pub title: String,
    pub process_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SttCaptureConfig {
    pub source: String, // "mic" | "window" | "all"
    pub mode: String,   // "near-realtime" | "full"
    pub mic_device_id: Option<String>,
    pub target_pid: Option<u32>,
    pub mic_gain: Option<f32>,
    pub system_gain: Option<f32>,
    pub vad_threshold: Option<f32>,
    pub silence_ms: Option<u32>,
    pub max_segment_ms: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SttSessionInfo {
    pub session_id: String,
    pub source: String,
    pub mode: String,
    pub sample_rate: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SttLevelEvent {
    pub session_id: String,
    pub rms: f32,
    pub peak: f32,
    pub is_speaking: bool,
    pub elapsed_ms: u64,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SttSegmentEvent {
    pub session_id: String,
    pub seq: u32,
    pub start_ms: u64,
    pub end_ms: u64,
    pub duration_ms: u64,
    pub wav_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SttStopResult {
    pub session_id: String,
    pub duration_ms: u64,
    pub wav_base64: Option<String>,
    pub file_path: Option<String>,
    pub total_segments: u32,
}

pub struct CaptureWorkerResult {
    pub duration_ms: u64,
    pub wav_base64: Option<String>,
    pub file_path: Option<String>,
    pub total_segments: u32,
}

struct ActiveCapture {
    session_id: String,
    stop_flag: Arc<AtomicBool>,
    pause_flag: Arc<AtomicBool>,
    join_handle: Option<JoinHandle<Result<CaptureWorkerResult, String>>>,
}

pub struct SttAudioManager {
    active: Mutex<Option<ActiveCapture>>,
}

impl SttAudioManager {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(None),
        }
    }

    pub fn capabilities(&self) -> SttCapabilities {
        #[cfg(target_os = "windows")]
        {
            SttCapabilities {
                native_capture: true,
                platform: "windows-wasapi".to_string(),
                sources: vec!["mic".to_string(), "window".to_string(), "all".to_string()],
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            SttCapabilities {
                native_capture: false,
                platform: std::env::consts::OS.to_string(),
                sources: vec![],
            }
        }
    }

    pub fn list_devices(&self) -> Result<Vec<SttAudioDevice>, String> {
        #[cfg(target_os = "windows")]
        {
            win_impl::list_audio_inputs()
        }
        #[cfg(not(target_os = "windows"))]
        {
            Ok(vec![])
        }
    }

    pub fn list_windows(&self) -> Result<Vec<SttWindowTarget>, String> {
        #[cfg(target_os = "windows")]
        {
            win_impl::list_capturable_windows()
        }
        #[cfg(not(target_os = "windows"))]
        {
            Ok(vec![])
        }
    }

    pub fn start_capture(
        &self,
        app: AppHandle,
        config: SttCaptureConfig,
    ) -> Result<SttSessionInfo, String> {
        #[cfg(not(target_os = "windows"))]
        {
            let _ = (app, config);
            return Err("Native WASAPI capture is only supported on Windows; use WebAudio fallback".to_string());
        }

        #[cfg(target_os = "windows")]
        {
            let mut guard = self.active.lock().map_err(|e| e.to_string())?;
            if let Some(mut prev) = guard.take() {
                prev.stop_flag.store(true, Ordering::SeqCst);
                if let Some(jh) = prev.join_handle.take() {
                    let _ = jh.join();
                }
            }

            let session_id = uuid::Uuid::new_v4().to_string();
            let stop_flag = Arc::new(AtomicBool::new(false));
            let pause_flag = Arc::new(AtomicBool::new(false));

            let info = SttSessionInfo {
                session_id: session_id.clone(),
                source: config.source.clone(),
                mode: config.mode.clone(),
                sample_rate: 16_000,
            };

            let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<(), String>>();
            let sid = session_id.clone();
            let sf = Arc::clone(&stop_flag);
            let pf = Arc::clone(&pause_flag);

            let jh = std::thread::Builder::new()
                .name("tomo-stt-capture".to_string())
                .spawn(move || win_impl::run_capture_loop(app, sid, config, sf, pf, ready_tx))
                .map_err(|e| format!("Failed to spawn capture thread: {e}"))?;

            match ready_rx.recv_timeout(std::time::Duration::from_secs(5)) {
                Ok(Ok(())) => {}
                Ok(Err(err)) => {
                    stop_flag.store(true, Ordering::SeqCst);
                    let _ = jh.join();
                    return Err(err);
                }
                Err(_) => {
                    stop_flag.store(true, Ordering::SeqCst);
                    let _ = jh.join();
                    return Err("Timed out initializing Windows WASAPI audio capture".to_string());
                }
            }

            *guard = Some(ActiveCapture {
                session_id,
                stop_flag,
                pause_flag,
                join_handle: Some(jh),
            });

            Ok(info)
        }
    }

    pub fn pause_capture(&self) -> Result<(), String> {
        let guard = self.active.lock().map_err(|e| e.to_string())?;
        if let Some(active) = guard.as_ref() {
            active.pause_flag.store(true, Ordering::SeqCst);
            Ok(())
        } else {
            Err("No active STT capture session".to_string())
        }
    }

    pub fn resume_capture(&self) -> Result<(), String> {
        let guard = self.active.lock().map_err(|e| e.to_string())?;
        if let Some(active) = guard.as_ref() {
            active.pause_flag.store(false, Ordering::SeqCst);
            Ok(())
        } else {
            Err("No active STT capture session".to_string())
        }
    }

    pub fn stop_capture(&self) -> Result<SttStopResult, String> {
        let mut guard = self.active.lock().map_err(|e| e.to_string())?;
        let mut active = guard
            .take()
            .ok_or_else(|| "No active STT capture session".to_string())?;
        active.stop_flag.store(true, Ordering::SeqCst);

        let worker_res = if let Some(jh) = active.join_handle.take() {
            jh.join()
                .map_err(|_| "Capture thread panicked".to_string())??
        } else {
            CaptureWorkerResult {
                duration_ms: 0,
                wav_base64: None,
                file_path: None,
                total_segments: 0,
            }
        };

        Ok(SttStopResult {
            session_id: active.session_id,
            duration_ms: worker_res.duration_ms,
            wav_base64: worker_res.wav_base64,
            file_path: worker_res.file_path,
            total_segments: worker_res.total_segments,
        })
    }
}

pub fn encode_wav_i16(samples: &[i16], sample_rate: u32) -> Vec<u8> {
    let data_bytes = (samples.len() * 2) as u32;
    let riff_size = 36 + data_bytes;
    let byte_rate = sample_rate * 2;
    let mut out = Vec::with_capacity(44 + samples.len() * 2);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes()); // PCM fmt chunk size
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    out.extend_from_slice(&1u16.to_le_bytes()); // Mono
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes()); // Block align
    out.extend_from_slice(&16u16.to_le_bytes()); // Bits per sample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());
    for &s in samples {
        out.extend_from_slice(&s.to_le_bytes());
    }
    out
}

#[cfg(target_os = "windows")]
mod win_impl {
    use super::*;
    use base64::{engine::general_purpose, Engine as _};
    use std::collections::{HashMap, VecDeque};
    use std::fs::File;
    use std::io::{Seek, SeekFrom, Write};
    use std::sync::mpsc::Sender;
    use std::time::{Duration, Instant};
    use sysinfo::{Pid, ProcessRefreshKind, RefreshKind, System};
    use wasapi::{
        initialize_mta, AudioCaptureClient, AudioClient, DeviceEnumerator, Direction, SampleType,
        StreamMode, WaveFormat,
    };
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
        IsWindowVisible,
    };

    const TARGET_RATE: u32 = 16_000;

    pub fn list_audio_inputs() -> Result<Vec<SttAudioDevice>, String> {
        let _ = initialize_mta();
        let enumerator = DeviceEnumerator::new().map_err(|e| e.to_string())?;
        let default_id = enumerator
            .get_default_device(Direction::Capture)
            .ok()
            .and_then(|d| d.get_id().ok());

        let collection = enumerator
            .get_device_collection(Direction::Capture)
            .map_err(|e| e.to_string())?;

        let mut devices = Vec::new();
        for dev_res in &collection {
            let Ok(dev) = dev_res else { continue };
            let Ok(id) = dev.get_id() else { continue };
            let name = dev.get_friendlyname().unwrap_or_else(|_| id.clone());
            let is_default = default_id.as_deref() == Some(id.as_str());
            devices.push(SttAudioDevice {
                id,
                name,
                is_default,
            });
        }
        Ok(devices)
    }

    struct RawWinInfo {
        hwnd: u64,
        pid: u32,
        title: String,
    }

    unsafe extern "system" fn enum_windows_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return 1;
        }
        let mut buf = vec![0u16; (len as usize) + 1];
        let copied = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if copied <= 0 {
            return 1;
        }
        let title = String::from_utf16_lossy(&buf[..copied as usize])
            .trim()
            .to_string();
        if title.is_empty() {
            return 1;
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return 1;
        }

        let out = &mut *(lparam as *mut Vec<RawWinInfo>);
        out.push(RawWinInfo {
            hwnd: hwnd as u64,
            pid,
            title,
        });
        1
    }

    pub fn list_capturable_windows() -> Result<Vec<SttWindowTarget>, String> {
        let mut raw_windows: Vec<RawWinInfo> = Vec::new();
        unsafe {
            EnumWindows(
                Some(enum_windows_cb),
                (&mut raw_windows as *mut Vec<RawWinInfo>) as LPARAM,
            );
        }

        let mut sys = System::new_with_specifics(
            RefreshKind::nothing().with_processes(ProcessRefreshKind::nothing()),
        );
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

        let mut proc_info: HashMap<u32, (String, Option<u32>)> = HashMap::new();
        for (pid, proc_item) in sys.processes() {
            let name = proc_item.name().to_string_lossy().to_string();
            let parent = proc_item.parent().map(|p: Pid| p.as_u32());
            proc_info.insert(pid.as_u32(), (name, parent));
        }

        let self_pid = std::process::id();
        let mut result = Vec::new();
        for w in raw_windows {
            if w.pid == self_pid {
                continue;
            }
            if matches!(
                w.title.as_str(),
                "Program Manager" | "Windows Input Experience" | "MSCTFIME UI" | "Default IME"
            ) {
                continue;
            }

            let proc_name = proc_info
                .get(&w.pid)
                .map(|(n, _)| n.clone())
                .unwrap_or_else(|| "app.exe".to_string());

            // Walk up parent chain while parent shares the same executable name (e.g., Chrome/Edge/Electron)
            let mut root_pid = w.pid;
            let mut hops = 0;
            while hops < 6 {
                hops += 1;
                if let Some((_, Some(ppid))) = proc_info.get(&root_pid) {
                    if let Some((pname, _)) = proc_info.get(ppid) {
                        if pname.eq_ignore_ascii_case(&proc_name) {
                            root_pid = *ppid;
                            continue;
                        }
                    }
                }
                break;
            }

            result.push(SttWindowTarget {
                hwnd: w.hwnd,
                pid: w.pid,
                root_pid,
                title: w.title,
                process_name: proc_name,
            });
        }

        result.sort_by(|a, b| a.process_name.cmp(&b.process_name).then(a.title.cmp(&b.title)));
        Ok(result)
    }

    struct CaptureStreamInfo {
        capture_client: AudioCaptureClient,
        sample_rate: u32,
        channels: usize,
        is_float: bool,
        bits_per_sample: u16,
    }

    fn try_init_stream(
        client: &mut AudioClient,
        allow_mixformat_fallback: bool,
    ) -> Result<CaptureStreamInfo, String> {
        let candidates = [
            (16_000u32, 1usize, SampleType::Float, 32u16),
            (48_000u32, 2usize, SampleType::Float, 32u16),
            (44_100u32, 2usize, SampleType::Float, 32u16),
        ];

        for (rate, ch, stype, bits) in candidates {
            let fmt = WaveFormat::new(bits as usize, bits as usize, stype, rate as usize, ch, None);
            let mode = StreamMode::PollingShared {
                autoconvert: true,
                buffer_duration_hns: 500_000,
            };
            if client.initialize_client(&fmt, Direction::Capture, mode, None).is_ok() {
                let cap = client
                    .get_audiocaptureclient()
                    .map_err(|e| format!("get_audiocaptureclient failed: {e}"))?;
                client
                    .start_stream()
                    .map_err(|e| format!("start_stream failed: {e}"))?;
                return Ok(CaptureStreamInfo {
                    capture_client: cap,
                    sample_rate: rate,
                    channels: ch,
                    is_float: true,
                    bits_per_sample: bits,
                });
            }
        }

        if allow_mixformat_fallback {
            let mix = client
                .get_mixformat()
                .map_err(|e| format!("get_mixformat failed: {e}"))?;
            let mode = StreamMode::PollingShared {
                autoconvert: true,
                buffer_duration_hns: 500_000,
            };
            client
                .initialize_client(&mix, Direction::Capture, mode, None)
                .map_err(|e| format!("initialize_client(mix) failed: {e}"))?;
            let cap = client
                .get_audiocaptureclient()
                .map_err(|e| format!("get_audiocaptureclient failed: {e}"))?;
            client
                .start_stream()
                .map_err(|e| format!("start_stream failed: {e}"))?;
            let is_float = matches!(mix.get_subformat(), Ok(SampleType::Float));
            return Ok(CaptureStreamInfo {
                capture_client: cap,
                sample_rate: mix.get_samplespersec(),
                channels: mix.get_nchannels() as usize,
                is_float,
                bits_per_sample: mix.get_bitspersample(),
            });
        }

        Err("Failed to initialize WASAPI capture stream".to_string())
    }

    fn decode_bytes_to_mono_16k(
        bytes: &[u8],
        channels: usize,
        sample_rate: u32,
        is_float: bool,
        bits_per_sample: u16,
    ) -> Vec<f32> {
        let ch = channels.max(1);
        let bytes_per_sample = (bits_per_sample / 8).max(1) as usize;
        let frame_bytes = ch * bytes_per_sample;
        if frame_bytes == 0 || bytes.len() < frame_bytes {
            return Vec::new();
        }
        let n_frames = bytes.len() / frame_bytes;
        let mut mono = Vec::with_capacity(n_frames);

        for frame_idx in 0..n_frames {
            let base = frame_idx * frame_bytes;
            let mut sum = 0.0f32;
            for c in 0..ch {
                let off = base + c * bytes_per_sample;
                let sample = if is_float && bytes_per_sample == 4 {
                    f32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]])
                } else if !is_float && bytes_per_sample == 2 {
                    i16::from_le_bytes([bytes[off], bytes[off + 1]]) as f32 / 32768.0
                } else if !is_float && bytes_per_sample == 4 {
                    i32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]])
                        as f32
                        / 2_147_483_648.0
                } else {
                    0.0
                };
                sum += sample;
            }
            mono.push(sum / ch as f32);
        }

        if sample_rate == TARGET_RATE || mono.is_empty() {
            return mono;
        }

        let ratio = sample_rate as f64 / TARGET_RATE as f64;
        let out_len = ((mono.len() as f64) / ratio).floor() as usize;
        if out_len == 0 {
            return Vec::new();
        }
        let mut resampled = Vec::with_capacity(out_len);
        if ratio > 1.0 {
            // Box-filter averaging prevents aliasing when downsampling 48kHz/44.1kHz -> 16kHz
            for i in 0..out_len {
                let start_idx = ((i as f64) * ratio).floor() as usize;
                let end_idx = (((i + 1) as f64) * ratio)
                    .ceil()
                    .min(mono.len() as f64) as usize;
                if end_idx > start_idx {
                    let slice = &mono[start_idx..end_idx];
                    let avg = slice.iter().copied().sum::<f32>() / slice.len() as f32;
                    resampled.push(avg);
                } else {
                    resampled.push(mono[start_idx.min(mono.len() - 1)]);
                }
            }
        } else {
            for i in 0..out_len {
                let src_pos = i as f64 * ratio;
                let idx = src_pos.floor() as usize;
                let frac = (src_pos - idx as f64) as f32;
                let s0 = mono[idx.min(mono.len() - 1)];
                let s1 = mono[(idx + 1).min(mono.len() - 1)];
                resampled.push(s0 + (s1 - s0) * frac);
            }
        }
        resampled
    }

    fn drain_capture_client(stream: &CaptureStreamInfo, temp_buf: &mut VecDeque<u8>) -> Vec<f32> {
        let mut out = Vec::new();
        loop {
            let next_frames = match stream.capture_client.get_next_packet_size() {
                Ok(Some(n)) if n > 0 => n,
                _ => break,
            };
            temp_buf.clear();
            let _ = next_frames;
            if stream.capture_client.read_from_device_to_deque(temp_buf).is_err() {
                break;
            }
            if temp_buf.is_empty() {
                break;
            }
            let contiguous = temp_buf.make_contiguous();
            let chunk = decode_bytes_to_mono_16k(
                contiguous,
                stream.channels,
                stream.sample_rate,
                stream.is_float,
                stream.bits_per_sample,
            );
            out.extend_from_slice(&chunk);
        }
        out
    }

    fn open_mic_stream(mic_device_id: Option<&str>) -> Result<(AudioClient, CaptureStreamInfo), String> {
        let enumerator = DeviceEnumerator::new().map_err(|e| e.to_string())?;
        let device = if let Some(id) = mic_device_id.filter(|s| !s.trim().is_empty()) {
            enumerator
                .get_device(id)
                .or_else(|_| enumerator.get_default_device(Direction::Capture))
                .map_err(|e| format!("Failed to open microphone: {e}"))?
        } else {
            enumerator
                .get_default_device(Direction::Capture)
                .map_err(|e| format!("No default microphone found: {e}"))?
        };
        let mut client = device
            .get_iaudioclient()
            .map_err(|e| format!("Mic get_iaudioclient failed: {e}"))?;
        let info = try_init_stream(&mut client, true)?;
        Ok((client, info))
    }

    fn open_system_or_window_stream(
        target_pid: Option<u32>,
    ) -> Result<(AudioClient, CaptureStreamInfo), String> {
        if let Some(pid) = target_pid {
            let mut client = AudioClient::new_application_loopback_client(pid, true)
                .map_err(|e| format!("Process loopback failed for PID {pid}: {e}"))?;
            let info = try_init_stream(&mut client, false)?;
            Ok((client, info))
        } else {
            let enumerator = DeviceEnumerator::new().map_err(|e| e.to_string())?;
            let device = enumerator
                .get_default_device(Direction::Render)
                .map_err(|e| format!("No default audio output device found: {e}"))?;
            let mut client = device
                .get_iaudioclient()
                .map_err(|e| format!("Loopback get_iaudioclient failed: {e}"))?;
            let info = try_init_stream(&mut client, true)?;
            Ok((client, info))
        }
    }

    pub fn run_capture_loop(
        app: AppHandle,
        session_id: String,
        config: SttCaptureConfig,
        stop_flag: Arc<AtomicBool>,
        pause_flag: Arc<AtomicBool>,
        ready_tx: Sender<Result<(), String>>,
    ) -> Result<CaptureWorkerResult, String> {
        let _ = initialize_mta();

        let source = config.source.to_lowercase();
        let near_realtime = config.mode != "full";
        let mic_gain = config.mic_gain.unwrap_or(1.0).clamp(0.0, 2.0);
        let sys_gain = config.system_gain.unwrap_or(1.0).clamp(0.0, 2.0);
        let vad_threshold = config.vad_threshold.unwrap_or(0.012).clamp(0.002, 0.2);
        let silence_ms = config.silence_ms.unwrap_or(750).max(300) as usize;
        let max_segment_ms = config.max_segment_ms.unwrap_or(12_000).max(3_000) as usize;

        let mut mic_stream: Option<(AudioClient, CaptureStreamInfo)> = None;
        let mut loop_stream: Option<(AudioClient, CaptureStreamInfo)> = None;

        let init_res: Result<(), String> = (|| {
            match source.as_str() {
                "mic" => {
                    mic_stream = Some(open_mic_stream(config.mic_device_id.as_deref())?);
                }
                "window" => {
                    let pid = config
                        .target_pid
                        .ok_or_else(|| "targetPid is required for window source".to_string())?;
                    loop_stream = Some(open_system_or_window_stream(Some(pid))?);
                }
                "all" => {
                    mic_stream = Some(open_mic_stream(config.mic_device_id.as_deref())?);
                    loop_stream = Some(open_system_or_window_stream(config.target_pid)?);
                }
                other => {
                    return Err(format!("Unsupported STT source: {other}"));
                }
            }
            Ok(())
        })();

        if let Err(err) = init_res {
            let _ = ready_tx.send(Err(err.clone()));
            return Err(err);
        }
        let _ = ready_tx.send(Ok(()));

        let temp_path = if !near_realtime {
            Some(std::env::temp_dir().join(format!("tomo-stt-{session_id}.wav")))
        } else {
            None
        };
        let mut wav_file = if let Some(path) = temp_path.as_ref() {
            let mut f = File::create(path).map_err(|e| format!("Failed creating WAV file: {e}"))?;
            f.write_all(&[0u8; 44]).map_err(|e| e.to_string())?;
            Some(f)
        } else {
            None
        };

        let mut mic_raw = VecDeque::<u8>::with_capacity(8192);
        let mut loop_raw = VecDeque::<u8>::with_capacity(8192);
        let mut mic_q = VecDeque::<f32>::with_capacity(16_000);
        let mut loop_q = VecDeque::<f32>::with_capacity(16_000);

        let preroll_cap = (TARGET_RATE as usize * 300) / 1000; // 300ms
        let silence_samples_limit = (TARGET_RATE as usize * silence_ms) / 1000;
        let max_seg_samples = (TARGET_RATE as usize * max_segment_ms) / 1000;
        let min_speech_samples = (TARGET_RATE as usize * 600) / 1000;

        let mut preroll: VecDeque<i16> = VecDeque::with_capacity(preroll_cap);
        let mut active_speech: Vec<i16> = Vec::new();
        let mut speaking = false;
        let mut speech_frames = 0u32;
        let mut silence_samples = 0usize;
        let mut idle_ticks = 0u32;
        let mut seg_start_ms = 0u64;
        let mut seq = 0u32;
        let mut total_samples_written = 0u64;

        let mut last_level_emit = Instant::now();
        let mut level_rms_acc = 0.0f32;
        let mut level_peak = 0.0f32;
        let mut level_count = 0usize;

        let emit_segment = |samples: &[i16], seg_seq: u32, start_ms: u64, end_ms: u64| {
            let wav_bytes = encode_wav_i16(samples, TARGET_RATE);
            let b64 = general_purpose::STANDARD.encode(&wav_bytes);
            let _ = app.emit(
                "stt://segment",
                SttSegmentEvent {
                    session_id: session_id.clone(),
                    seq: seg_seq,
                    start_ms,
                    end_ms,
                    duration_ms: end_ms.saturating_sub(start_ms),
                    wav_base64: b64,
                },
            );
        };

        while !stop_flag.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(20));

            if let Some((_, ref stream)) = mic_stream {
                let samples = drain_capture_client(stream, &mut mic_raw);
                mic_q.extend(samples);
            }
            if let Some((_, ref stream)) = loop_stream {
                let samples = drain_capture_client(stream, &mut loop_raw);
                loop_q.extend(samples);
            }

            if pause_flag.load(Ordering::Relaxed) {
                mic_q.clear();
                loop_q.clear();
                continue;
            }

            // Avoid injecting 0-sample gaps into live speech; only emit 20ms silence after >=2 idle ticks
            let tick_samples = 320usize;
            while mic_q.len() > 4800 {
                mic_q.pop_front();
            }
            while loop_q.len() > 4800 {
                loop_q.pop_front();
            }

            let frame_len = match source.as_str() {
                "mic" => {
                    if mic_q.is_empty() {
                        0
                    } else {
                        idle_ticks = 0;
                        mic_q.len()
                    }
                }
                "window" => {
                    if !loop_q.is_empty() {
                        idle_ticks = 0;
                        loop_q.len()
                    } else {
                        idle_ticks = idle_ticks.saturating_add(1);
                        if idle_ticks >= 2 { tick_samples } else { 0 }
                    }
                }
                "all" => {
                    if !mic_q.is_empty() || !loop_q.is_empty() {
                        idle_ticks = 0;
                        mic_q.len().max(loop_q.len())
                    } else {
                        idle_ticks = idle_ticks.saturating_add(1);
                        if idle_ticks >= 2 { tick_samples } else { 0 }
                    }
                }
                _ => 0,
            };

            let mut mixed = Vec::with_capacity(frame_len);
            for _ in 0..frame_len {
                let m = mic_q.pop_front().unwrap_or(0.0) * mic_gain;
                let s = loop_q.pop_front().unwrap_or(0.0) * sys_gain;
                let combined = match source.as_str() {
                    "mic" => m,
                    "window" => s,
                    _ => (m + s).tanh(),
                };
                mixed.push(combined);
            }

            if mixed.is_empty() {
                continue;
            }

            // Compute RMS / Peak for level meter & VAD
            let mut sq_sum = 0.0f32;
            let mut frame_peak = 0.0f32;
            let mut i16_chunk = Vec::with_capacity(mixed.len());
            for &s in &mixed {
                let clamped = s.clamp(-1.0, 1.0);
                sq_sum += clamped * clamped;
                let abs = clamped.abs();
                if abs > frame_peak {
                    frame_peak = abs;
                }
                i16_chunk.push((clamped * 32767.0) as i16);
            }
            let rms = (sq_sum / mixed.len() as f32).sqrt();
            level_rms_acc += rms;
            if frame_peak > level_peak {
                level_peak = frame_peak;
            }
            level_count += 1;

            if let Some(ref mut f) = wav_file {
                let mut byte_buf = Vec::with_capacity(i16_chunk.len() * 2);
                for &v in &i16_chunk {
                    byte_buf.extend_from_slice(&v.to_le_bytes());
                }
                let _ = f.write_all(&byte_buf);
            }

            let cur_ms = (total_samples_written * 1000) / TARGET_RATE as u64;
            total_samples_written += i16_chunk.len() as u64;

            if near_realtime {
                if rms >= vad_threshold {
                    speech_frames = speech_frames.saturating_add(1);
                    if !speaking {
                        speaking = true;
                        silence_samples = 0;
                        let pre_ms = (preroll.len() as u64 * 1000) / TARGET_RATE as u64;
                        seg_start_ms = cur_ms.saturating_sub(pre_ms);
                        active_speech.clear();
                        active_speech.extend(preroll.iter().copied());
                    } else {
                        silence_samples = 0;
                    }
                    active_speech.extend_from_slice(&i16_chunk);
                } else if speaking {
                    active_speech.extend_from_slice(&i16_chunk);
                    silence_samples += i16_chunk.len();
                    if silence_samples >= silence_samples_limit {
                        let end_ms = (total_samples_written * 1000) / TARGET_RATE as u64;
                        if speech_frames >= 3 && active_speech.len() >= min_speech_samples {
                            seq += 1;
                            emit_segment(&active_speech, seq, seg_start_ms, end_ms);
                        }
                        active_speech.clear();
                        speaking = false;
                        speech_frames = 0;
                        silence_samples = 0;
                    }
                } else {
                    for &s in &i16_chunk {
                        if preroll.len() >= preroll_cap {
                            preroll.pop_front();
                        }
                        preroll.push_back(s);
                    }
                }

                if speaking && active_speech.len() >= max_seg_samples {
                    let end_ms = (total_samples_written * 1000) / TARGET_RATE as u64;
                    seq += 1;
                    emit_segment(&active_speech, seq, seg_start_ms, end_ms);
                    active_speech.clear();
                    seg_start_ms = end_ms;
                    silence_samples = 0;
                }
            }

            if last_level_emit.elapsed() >= Duration::from_millis(60) && level_count > 0 {
                let avg_rms = level_rms_acc / level_count as f32;
                let _ = app.emit(
                    "stt://level",
                    SttLevelEvent {
                        session_id: session_id.clone(),
                        rms: avg_rms,
                        peak: level_peak,
                        is_speaking: speaking || avg_rms >= vad_threshold,
                        elapsed_ms: (total_samples_written * 1000) / TARGET_RATE as u64,
                        source: source.clone(),
                    },
                );
                level_rms_acc = 0.0;
                level_peak = 0.0;
                level_count = 0;
                last_level_emit = Instant::now();
            }
        }

        if let Some((client, _)) = mic_stream {
            let _ = client.stop_stream();
        }
        if let Some((client, _)) = loop_stream {
            let _ = client.stop_stream();
        }

        let total_duration_ms = (total_samples_written * 1000) / TARGET_RATE as u64;

        if near_realtime && speaking && active_speech.len() >= (TARGET_RATE as usize * 300) / 1000 {
            seq += 1;
            emit_segment(&active_speech, seq, seg_start_ms, total_duration_ms);
        }

        let mut final_b64 = None;
        let mut final_path_str = None;
        if let (Some(mut f), Some(path)) = (wav_file, temp_path) {
            let data_bytes = (total_samples_written * 2) as u32;
            let riff_size = 36 + data_bytes;
            let _ = f.seek(SeekFrom::Start(0));
            let mut hdr = Vec::with_capacity(44);
            hdr.extend_from_slice(b"RIFF");
            hdr.extend_from_slice(&riff_size.to_le_bytes());
            hdr.extend_from_slice(b"WAVE");
            hdr.extend_from_slice(b"fmt ");
            hdr.extend_from_slice(&16u32.to_le_bytes());
            hdr.extend_from_slice(&1u16.to_le_bytes());
            hdr.extend_from_slice(&1u16.to_le_bytes());
            hdr.extend_from_slice(&TARGET_RATE.to_le_bytes());
            hdr.extend_from_slice(&(TARGET_RATE * 2).to_le_bytes());
            hdr.extend_from_slice(&2u16.to_le_bytes());
            hdr.extend_from_slice(&16u16.to_le_bytes());
            hdr.extend_from_slice(b"data");
            hdr.extend_from_slice(&data_bytes.to_le_bytes());
            let _ = f.write_all(&hdr);
            let _ = f.flush();
            drop(f);

            if let Ok(meta) = std::fs::metadata(&path) {
                if meta.len() > 44 && meta.len() <= 24 * 1024 * 1024 {
                    if let Ok(bytes) = std::fs::read(&path) {
                        final_b64 = Some(general_purpose::STANDARD.encode(&bytes));
                    }
                    let _ = std::fs::remove_file(&path);
                } else {
                    final_path_str = Some(path.to_string_lossy().to_string());
                }
            }
        }

        Ok(CaptureWorkerResult {
            duration_ms: total_duration_ms,
            wav_base64: final_b64,
            file_path: final_path_str,
            total_segments: seq,
        })
    }
}
