import { QueryClient } from "@tanstack/react-query";
import { toApiError } from "../api/errors";

const retry = (failureCount: number, error: unknown) =>
  failureCount < 2 && toApiError(error).retryable;

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      // Realtime events invalidate queries, so data stays fresh without polling or focus refetches.
      queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry },
      mutations: { retry },
    },
  });
}
