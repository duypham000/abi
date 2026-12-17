use crate::services::stt_audio_service::{
    SttAudioDevice, SttAudioManager, SttCapabilities, SttCaptureConfig, SttSessionInfo,
    SttStopResult, SttWindowTarget,
};
use tauri::{AppHandle, State};

#[tauri::command]
pub fn cmd_stt_capabilities(manager: State<'_, SttAudioManager>) -> SttCapabilities {
    manager.capabilities()
}

#[tauri::command]
pub fn cmd_stt_list_devices(
    manager: State<'_, SttAudioManager>,
) -> Result<Vec<SttAudioDevice>, String> {
    manager.list_devices()
}

#[tauri::command]
pub fn cmd_stt_list_windows(
    manager: State<'_, SttAudioManager>,
) -> Result<Vec<SttWindowTarget>, String> {
    manager.list_windows()
}

#[tauri::command]
pub fn cmd_stt_start_capture(
    app: AppHandle,
    manager: State<'_, SttAudioManager>,
    config: SttCaptureConfig,
) -> Result<SttSessionInfo, String> {
    manager.start_capture(app, config)
}

#[tauri::command]
pub fn cmd_stt_pause_capture(manager: State<'_, SttAudioManager>) -> Result<(), String> {
    manager.pause_capture()
}

#[tauri::command]
pub fn cmd_stt_resume_capture(manager: State<'_, SttAudioManager>) -> Result<(), String> {
    manager.resume_capture()
}

#[tauri::command]
pub fn cmd_stt_stop_capture(manager: State<'_, SttAudioManager>) -> Result<SttStopResult, String> {
    manager.stop_capture()
}
