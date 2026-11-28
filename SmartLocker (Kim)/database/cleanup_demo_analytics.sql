-- Remove only records inserted by seed_demo_analytics.sql.
USE SmartLocker;
START TRANSACTION;

SET @demo_email = 'demo.analytics@umak.edu.ph';
SET @demo_student_id = 'DEMO-ANALYTICS-001';
SET @demo_user_id = (
  SELECT id FROM users
  WHERE email = @demo_email AND student_id = @demo_student_id
  LIMIT 1
);

DELETE p
FROM reservation_payments p
INNER JOIN reservations r ON r.id = p.reservation_id
WHERE r.user_id = @demo_user_id
  AND r.purpose LIKE 'DEMO ANALYTICS SEED:%';

DELETE FROM reservations
WHERE user_id = @demo_user_id
  AND purpose LIKE 'DEMO ANALYTICS SEED:%';

DELETE FROM access_logs
WHERE details LIKE 'DEMO ANALYTICS SEED:%';

DELETE FROM maintenance_reports
WHERE description LIKE 'DEMO ANALYTICS SEED:%';

DELETE FROM login_activity
WHERE identifier = @demo_email;

DELETE FROM admin_audit_logs
WHERE details LIKE 'DEMO ANALYTICS SEED:%';

-- Preserve the demo student if any unrelated record now references it.
DELETE FROM users
WHERE id = @demo_user_id
  AND email = @demo_email
  AND student_id = @demo_student_id
  AND NOT EXISTS (SELECT 1 FROM locker_assignments WHERE user_id = @demo_user_id)
  AND NOT EXISTS (SELECT 1 FROM reservations WHERE user_id = @demo_user_id)
  AND NOT EXISTS (SELECT 1 FROM access_logs WHERE user_id = @demo_user_id)
  AND NOT EXISTS (SELECT 1 FROM maintenance_reports WHERE reported_by = @demo_user_id)
  AND NOT EXISTS (SELECT 1 FROM login_activity WHERE user_id = @demo_user_id)
  AND NOT EXISTS (SELECT 1 FROM login_attempts WHERE user_id = @demo_user_id)
  AND NOT EXISTS (SELECT 1 FROM email_verification_tokens WHERE user_id = @demo_user_id)
  AND NOT EXISTS (SELECT 1 FROM password_reset_tokens WHERE user_id = @demo_user_id);

COMMIT;
