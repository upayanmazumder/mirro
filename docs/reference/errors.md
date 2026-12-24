# Error catalog

This page lists the shared error codes.
Change `catalog/errors.yaml` and run `make gen`.
Clients display the catalog message, not the server message.

| Code                         | HTTP status | Message                                                                   | WebSocket close |
| ---------------------------- | ----------- | ------------------------------------------------------------------------- | --------------- |
| `internal_error`             | 500         | An internal error occurred.                                               | —               |
| `validation_error`           | 422         | Check the input fields.                                                   | —               |
| `unauthenticated`            | 401         | Sign in to continue.                                                      | 4401            |
| `token_expired`              | 401         | Your sign-in expired. Sign in again.                                      | —               |
| `invalid_credentials`        | 401         | The email or password is incorrect.                                       | —               |
| `session_expired`            | 401         | Your session expired. Sign in again.                                      | —               |
| `session_revoked`            | 401         | Your session ended. Sign in again.                                        | 4401            |
| `csrf_origin_mismatch`       | 403         | This site is not allowed to do that.                                      | —               |
| `forbidden`                  | 403         | You do not have permission.                                               | —               |
| `email_taken`                | 409         | This email is already registered.                                         | —               |
| `oauth_state_mismatch`       | 400         | The sign-in state is invalid.                                             | —               |
| `oauth_provider_unavailable` | 503         | GitHub sign-in is unavailable.                                            | —               |
| `oauth_email_unverified`     | 422         | A verified email is required.                                             | —               |
| `workspace_not_found`        | 404         | The workspace was not found.                                              | —               |
| `board_not_found`            | 404         | The board was not found.                                                  | 4404            |
| `board_not_deleted`          | 409         | This board is not deleted.                                                | —               |
| `user_not_found`             | 404         | The user was not found.                                                   | —               |
| `member_not_found`           | 404         | The member was not found.                                                 | —               |
| `member_exists`              | 409         | This user is already a member.                                            | —               |
| `last_owner`                 | 409         | A workspace needs at least one owner. Make another member an owner first. | —               |
| `link_not_found`             | 404         | The share link was not found.                                             | —               |
| `link_expired`               | 410         | This share link expired or was revoked.                                   | —               |
| `object_not_found`           | 404         | We can't find that item.                                                  | —               |
| `board_full`                 | 409         | This board is full. Delete some items first.                              | —               |
| `version_not_found`          | 404         | The version was not found.                                                | —               |
| `version_restore_conflict`   | 409         | The version cannot be restored now.                                       | —               |
| `thread_not_found`           | 404         | The comment thread was not found.                                         | —               |
| `comment_not_found`          | 404         | The comment was not found.                                                | —               |
| `ai_job_not_found`           | 404         | We can't find that request to Mo.                                         | —               |
| `ai_job_state_conflict`      | 409         | Mo's request changed. Reload and try again.                               | —               |
| `not_revertible`             | 409         | Mo's change cannot be undone.                                             | —               |
| `ai_provider_unavailable`    | 503         | Mo is not available right now. Try again soon.                            | —               |
| `ai_output_invalid`          | 502         | Mo's answer was not usable. Try again.                                    | —               |
| `ai_job_timeout`             | 504         | Mo took too long. Try again.                                              | —               |
| `ai_job_retries_exhausted`   | 503         | Mo could not finish. Try again.                                           | —               |
| `audio_too_large`            | 413         | The audio file exceeds 2 MiB.                                             | —               |
| `unsupported_audio_type`     | 422         | Use WebM or Ogg audio.                                                    | —               |
| `audio_too_long`             | 422         | The recording is longer than 60 seconds. Record a shorter one.            | —               |
| `rate_limited`               | 429         | Too many tries. Wait a moment and try again.                              | 4429            |
| `invalid_cursor`             | 400         | This list is out of date. Reload it.                                      | —               |
| `idempotency_key_mismatch`   | 422         | This was already sent with other details. Reload and try again.           | —               |
| `idempotency_in_progress`    | 409         | This is still being saved. Wait a moment.                                 | —               |
| `read_only`                  | 403         | This board is read-only.                                                  | 4403            |
| `frame_too_large`            | 413         | That change is too large to send.                                         | 1009            |
| `not_found`                  | 404         | We can't find that.                                                       | —               |
| `service_unavailable`        | 503         | Mirro is not available right now. Try again soon.                         | —               |
| `request_too_large`          | 413         | That is too large to send.                                                | —               |
| `network_error`              | 503         | Check your network connection.                                            | —               |
| `request_timeout`            | 504         | That took too long. Try again.                                            | —               |
| `invalid_response`           | 502         | Mirro sent back something unexpected. Try again.                          | —               |

## Field errors

| Code             | Message template                             |
| ---------------- | -------------------------------------------- |
| `required`       | {field} is required.                         |
| `too_short`      | {field} must have at least {min} characters. |
| `too_long`       | {field} must have at most {max} characters.  |
| `invalid_format` | {field} has an invalid format.               |
| `out_of_range`   | {field} must be between {min} and {max}.     |
| `invalid_enum`   | Select a supported value for {field}.        |
| `https_required` | Use an HTTPS link for {field}.               |
| `unknown`        | Check {field}.                               |

## Related

- [HTTP API](http-api.md)
- [Configuration](configuration.md)
