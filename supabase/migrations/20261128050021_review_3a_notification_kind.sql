-- Editor workspace Phase 3a (1/2): notification_kind.review_comment_new (to admins, digest email).
-- Plan: docs/EDITOR_WORKSPACE_ARCHITECTURE.md section 12.
-- Alone in its migration: a new enum value cannot be used in the transaction that adds it.
alter type public.notification_kind add value 'review_comment_new';
