import {
  infiniteQueryOptions,
  type QueryFunction,
  type QueryKey,
  type skipToken,
} from "@tanstack/react-query";

type Page = { next_cursor: string | null };

type GeneratedInfinite<TPage extends Page, TKey extends QueryKey, TParam> = {
  queryKey: TKey;
  queryFn?: QueryFunction<TPage, TKey, TParam> | typeof skipToken;
};

/** Adds cursor paging to a generated infinite query. Changing the query key resets the cursor. */
export function withCursorPages<
  TPage extends Page,
  TKey extends QueryKey,
  TParam,
>(options: GeneratedInfinite<TPage, TKey, TParam>) {
  return infiniteQueryOptions({
    queryKey: options.queryKey,
    // The generator always emits a query function, and suspense queries reject the skipToken in its type.
    queryFn: options.queryFn as QueryFunction<TPage, TKey, TParam>,
    // An empty page object makes the generated query function use the key's own parameters for the first page.
    initialPageParam: {} as TParam,
    getNextPageParam: (lastPage: TPage) =>
      (lastPage.next_cursor ?? undefined) as TParam | undefined,
  });
}
