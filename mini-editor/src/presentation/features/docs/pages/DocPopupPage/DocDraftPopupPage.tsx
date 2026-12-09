import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCreateDocMutation } from "@/infrastructure/api/docsApi";
import { isMobile, isTauri } from "@/infrastructure/platform";
import { Loading } from "@/presentation/components/ui/Loading/Loading";

/**
 * Entry route for `/doc-popup/draft/:localId` (desktop quick-create popup) and
 * `/docs/draft/:localId` (mobile). Creates a local-first draft doc immediately
 * in SQLite (status = 0) and replaces the route with the concrete doc editor.
 */
export default function DocDraftPopupPage() {
  const navigate = useNavigate();
  const [createDoc] = useCreateDocMutation();
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  const createAndRedirect = useCallback(async () => {
    setError(null);
    try {
      const created = await createDoc({
        title: "Untitled",
        content: null,
        metadata: null,
        lastSync: null,
        status: 0,
      }).unwrap();
      const target = isMobile()
        ? `/docs/${created.id}`
        : `/doc-popup/${created.id}`;
      navigate(target, { replace: true });
    } catch (err: unknown) {
      const msg =
        err && typeof err === "object" && "message" in err
          ? String((err as { message?: unknown }).message)
          : "Không thể tạo tài liệu nháp mới";
      setError(msg);
    }
  }, [createDoc, navigate]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void createAndRedirect();
  }, [createAndRedirect]);

  const handleClose = async () => {
    if (isMobile()) {
      navigate(-1);
      return;
    }
    if (!isTauri()) return;
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().close();
  };

  if (error) {
    return (
      <div className="w-screen h-screen flex flex-col items-center justify-center gap-3 p-6 bg-background text-foreground">
        <p className="text-sm text-destructive">{error}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="px-3 py-1.5 text-sm rounded-md bg-primary text-primary-foreground"
            onClick={() => void createAndRedirect()}
          >
            Thử lại
          </button>
          <button
            type="button"
            className="px-3 py-1.5 text-sm rounded-md border border-border"
            onClick={() => void handleClose()}
          >
            Đóng
          </button>
        </div>
      </div>
    );
  }

  return <Loading variant="fullscreen" />;
}
