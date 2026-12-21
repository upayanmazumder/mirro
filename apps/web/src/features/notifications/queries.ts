import { listNotificationsInfiniteOptions } from "../../api/gen/@tanstack/react-query.gen";
import { cursorPages } from "../../api/pages";

export const notificationsQuery = () => ({ ...listNotificationsInfiniteOptions({}), ...cursorPages });
