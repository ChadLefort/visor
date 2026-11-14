-- Sessions from before local launch existed were password sessions. When the local tables first
-- appear, the owner's existing sessions get a password context, if the owner has a password.
INSERT OR IGNORE INTO `durable_session_context` (`session_id`, `source`, `device_id`)
SELECT `session`.`id`, 'password', NULL
FROM `durable_auth_session` AS `session`
INNER JOIN `durable_owner` AS `owner` ON `owner`.`singleton` = 1 AND `owner`.`user_id` = `session`.`user_id`
INNER JOIN `durable_auth_user` AS `user` ON `user`.`id` = `owner`.`user_id`
WHERE (
  SELECT `account`.`password`
  FROM `durable_auth_account` AS `account`
  WHERE `account`.`user_id` = `owner`.`user_id` AND `account`.`provider_id` = 'credential'
  LIMIT 1
) <> '';
