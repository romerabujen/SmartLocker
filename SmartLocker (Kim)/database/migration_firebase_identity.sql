-- Link the already-assigned student to their verified Firebase Authentication UID.
-- This does not create, release, or change any locker assignment.
USE SmartLocker;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS firebase_uid VARCHAR(128) NULL;

SET @firebase_uid_index_exists = (
  SELECT COUNT(*)
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND index_name = 'uq_users_firebase_uid'
);
SET @firebase_uid_index_sql = IF(
  @firebase_uid_index_exists = 0,
  'CREATE UNIQUE INDEX uq_users_firebase_uid ON users (firebase_uid)',
  'SELECT 1'
);
PREPARE firebase_uid_index_statement FROM @firebase_uid_index_sql;
EXECUTE firebase_uid_index_statement;
DEALLOCATE PREPARE firebase_uid_index_statement;

DROP PROCEDURE IF EXISTS map_existing_locker_student_firebase_uid;
DELIMITER $$
CREATE PROCEDURE map_existing_locker_student_firebase_uid()
BEGIN
  DECLARE active_assignment_count INT DEFAULT 0;
  DECLARE conflicting_uid_count INT DEFAULT 0;
  DECLARE conflicting_student_uid_count INT DEFAULT 0;

  SELECT COUNT(*)
    INTO active_assignment_count
  FROM locker_assignments a
  INNER JOIN lockers l ON l.id = a.locker_id
  INNER JOIN users u ON u.id = a.user_id
  WHERE l.locker_number = 'HPSB-F01-L01'
    AND u.student_id = 'K12150070'
    AND a.status = 'active';

  IF active_assignment_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Expected exactly one existing active assignment of HPSB-F01-L01 to K12150070; no mapping was applied.';
  END IF;

  SELECT COUNT(*)
    INTO conflicting_uid_count
  FROM users
  WHERE firebase_uid = 'XcdtGZqcBpMRdY3MNJdLNr4kPCv1'
    AND student_id <> 'K12150070';

  IF conflicting_uid_count > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The Firebase UID is already mapped to a different student; no mapping was applied.';
  END IF;

  SELECT COUNT(*)
    INTO conflicting_student_uid_count
  FROM users
  WHERE student_id = 'K12150070'
    AND firebase_uid IS NOT NULL
    AND firebase_uid <> 'XcdtGZqcBpMRdY3MNJdLNr4kPCv1';

  IF conflicting_student_uid_count > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'K12150070 already has a different Firebase UID; no mapping was applied.';
  END IF;

  UPDATE users
  SET firebase_uid = 'XcdtGZqcBpMRdY3MNJdLNr4kPCv1'
  WHERE student_id = 'K12150070'
    AND (firebase_uid IS NULL OR firebase_uid = 'XcdtGZqcBpMRdY3MNJdLNr4kPCv1');
END$$
DELIMITER ;

CALL map_existing_locker_student_firebase_uid();
DROP PROCEDURE map_existing_locker_student_firebase_uid;

SELECT u.student_id, u.firebase_uid, l.locker_number, a.status AS assignment_status
FROM users u
INNER JOIN locker_assignments a ON a.user_id = u.id AND a.status = 'active'
INNER JOIN lockers l ON l.id = a.locker_id
WHERE u.student_id = 'K12150070'
  AND l.locker_number = 'HPSB-F01-L01';
