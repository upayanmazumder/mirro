/** Cursor paging shared by every generated infinite query. Changing the query key resets the cursor. */
export const cursorPages = {
  initialPageParam: {},
  getNextPageParam: (lastPage: { next_cursor: string | null }) => lastPage.next_cursor ?? undefined,
};
