export type Usage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_1h_input_tokens?: number };
  total_tokens?: number;
};

type Metering = {
  id: string;
  user_id: string;
  model: string;
  hold_id: string;
  created_at: number;
};
export type UsageRecord = Metering &
  (
    | {
        purpose: "response" | "compact" | "desktop_app_ai";
        tokens: Usage | null;
      }
    | {
        purpose: "sandbox";
        tokens: { duration_ms: number; exit_code: number; saved_files: number };
      }
  );
