-- Every delete of a message with a reply draft keeps the draft, whatever
-- path deletes it: eviction past the newest kept, a renumbered folder, a
-- move, a signed-out account (#1397). The account is still in
-- mail_accounts then: each path deletes messages before the account.
-- `mail/kept-replies.ts` names the account with the same expression.
CREATE TRIGGER mail_messages_keep_draft BEFORE DELETE ON mail_messages
WHEN old.draft IS NOT NULL BEGIN
  INSERT INTO mail_kept_replies
    (account, message_id, from_name, from_address, subject, draft, draft_head, kept_at)
  VALUES (
    (SELECT json_array(lower(host), port, user) FROM mail_accounts LIMIT 1),
    coalesce(old.message_id, ''),
    old.from_name,
    old.from_address,
    old.subject,
    old.draft,
    old.draft_head,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  );
END;
