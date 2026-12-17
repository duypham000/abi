import { isTauri } from "@/infrastructure/platform";
import { createTauriSttCapture, type SttCaptureController } from "./tauriSttCapture";
import { createWebSttCapture } from "./webSttCapture";

let cachedController: SttCaptureController | null = null;

export async function getSttCaptureController(): Promise<SttCaptureController> {
  if (cachedController) return cachedController;

  if (isTauri()) {
    const tauriCtrl = createTauriSttCapture();
    try {
      const caps = await tauriCtrl.capabilities();
      if (caps.nativeCapture) {
        cachedController = tauriCtrl;
        return cachedController;
      }
    } catch {
      // Fallback to WebAudio if native capabilities unavailable
    }
  }

  cachedController = createWebSttCapture();
  return cachedController;
}
