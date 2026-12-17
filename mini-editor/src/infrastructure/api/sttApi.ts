import { baseApi } from "./baseApi";
import type {
  SttBackendStatus,
  SttProviderChoice,
  SttTranscribeResponse,
} from "@/core/interfaces/stt";

export interface TranscribeAudioArgs {
  blob: Blob;
  filename: string;
  language?: string;
  provider?: SttProviderChoice;
  prompt?: string;
  source?: string;
}

export const sttApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getSttStatus: builder.query<SttBackendStatus, void>({
      query: () => "/stt/status",
    }),
    transcribeSttAudio: builder.mutation<SttTranscribeResponse, TranscribeAudioArgs>({
      query: ({ blob, filename, language = "auto", provider = "auto", prompt, source = "mic" }) => {
        const form = new FormData();
        form.append("file", blob, filename);
        form.append("language", language);
        form.append("provider", provider);
        form.append("source", source);
        if (prompt && prompt.trim()) {
          form.append("prompt", prompt.trim());
        }
        return {
          url: "/stt/transcribe",
          method: "POST",
          body: form,
        };
      },
    }),
  }),
  overrideExisting: false,
});

export const {
  useGetSttStatusQuery,
  useLazyGetSttStatusQuery,
  useTranscribeSttAudioMutation,
} = sttApi;
