import { listNotificationsInfiniteOptions } from "../../api/gen/@tanstack/react-query.gen";
import { withCursorPages } from "../../api/pages";

export const notificationsQuery = () =>
  withCursorPages(listNotificationsInfiniteOptions({}));
