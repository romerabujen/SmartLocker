-- Add reversible demo records for reports, analytics, and the administrator audit log.
-- This only changes data when you run this file; it does not alter application code or schema.
-- The sample student uses an intentionally unusable password hash and cannot sign in.
-- Running this file again replaces only the records tagged with this demo marker.
-- All demo activity is dated between August 1, 2026 and October 27, 2026.

USE SmartLocker;
START TRANSACTION;

SET @demo_end_at = '2026-10-27 12:00:00';
SET @demo_start_at = '2026-08-01 00:00:00';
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

DELETE FROM users
WHERE id = @demo_user_id
  AND email = @demo_email
  AND student_id = @demo_student_id;

INSERT INTO users (
  last_name, first_name, middle_initial, student_id, email, password_hash
)
VALUES (
  'Demo', 'Analytics', NULL, @demo_student_id, @demo_email, '!DEMO_DATA_ONLY_NO_LOGIN!'
);

SET @demo_user_id = LAST_INSERT_ID();
SET @demo_admin_id = (SELECT id FROM admins ORDER BY id LIMIT 1);

-- Reservation history uses only completed, rejected, and cancelled states,
-- so demo records do not hold lockers or interfere with real reservations.
INSERT INTO reservations (
  locker_id, user_id, requested_at, starts_at, ends_at, duration, status, purpose
)
SELECT
  l.id,
  @demo_user_id,
  DATE_SUB(@demo_end_at, INTERVAL demo.days_ago DAY),
  GREATEST(
    @demo_start_at,
    DATE_SUB(
      @demo_end_at,
      INTERVAL (
        demo.days_ago + CASE demo.duration
          WHEN '1_week' THEN 7
          WHEN '1_month' THEN 30
          WHEN '3_months' THEN 90
          ELSE 7
        END
      ) DAY
    )
  ),
  DATE_SUB(@demo_end_at, INTERVAL demo.days_ago DAY),
  demo.duration,
  demo.status,
  CONCAT('DEMO ANALYTICS SEED: ', demo.label)
FROM (
  SELECT 'B1-F01-L01' AS locker_number, 2 AS days_ago, '1_week' AS duration, 'completed' AS status, 'completed reservation' AS label
  UNION ALL SELECT 'B1-F01-L02', 12, '1_month', 'completed', 'completed reservation'
  UNION ALL SELECT 'B1-F01-L03', 28, '3_months', 'rejected', 'rejected reservation'
  UNION ALL SELECT 'B1-F01-L04', 43, '1_week', 'cancelled', 'cancelled reservation'
  UNION ALL SELECT 'B1-F01-L05', 55, '1_month', 'completed', 'completed reservation'
  UNION ALL SELECT 'B1-F01-L06', 85, '1_week', 'completed', 'completed reservation'
) AS demo
INNER JOIN lockers l ON l.locker_number = demo.locker_number;

INSERT INTO reservation_payments (
  reservation_id, amount_pesos, payment_mode, status, expires_at, paid_at
)
SELECT
  r.id,
  CASE r.duration
    WHEN '1_week' THEN 50
    WHEN '1_month' THEN 100
    WHEN '3_months' THEN 150
    ELSE 50
  END,
  'simulation',
  CASE
    WHEN r.status = 'completed' THEN 'paid'
    WHEN r.status = 'cancelled' THEN 'refunded'
    ELSE 'failed'
  END,
  DATE_ADD(r.requested_at, INTERVAL 1 DAY),
  CASE WHEN r.status = 'completed' THEN DATE_ADD(r.requested_at, INTERVAL 1 HOUR) ELSE NULL END
FROM reservations r
WHERE r.user_id = @demo_user_id
  AND r.purpose LIKE 'DEMO ANALYTICS SEED:%';

INSERT INTO access_logs (
  locker_id, user_id, event_type, access_method, was_successful,
  occurred_at, details, ip_address
)
SELECT
  l.id,
  @demo_user_id,
  demo.event_type,
  demo.access_method,
  demo.was_successful,
  DATE_SUB(@demo_end_at, INTERVAL demo.days_ago DAY),
  CONCAT('DEMO ANALYTICS SEED: ', demo.label),
  demo.ip_address
FROM (
  SELECT 'B1-F01-L01' AS locker_number, 'unlocked' AS event_type, 'web' AS access_method, 1 AS was_successful, 0 AS days_ago, 'successful web unlock' AS label, '192.0.2.10' AS ip_address
  UNION ALL SELECT 'B1-F01-L01', 'opened', 'web', 1, 0, 'locker opened', '192.0.2.10'
  UNION ALL SELECT 'B1-F01-L02', 'access_denied', 'rfid', 0, 1, 'denied RFID access', '192.0.2.11'
  UNION ALL SELECT 'B1-F01-L03', 'unlocked', 'mobile', 1, 3, 'successful mobile unlock', '192.0.2.12'
  UNION ALL SELECT 'B1-F01-L04', 'forced_open', 'system', 0, 7, 'forced-open alert', '192.0.2.13'
  UNION ALL SELECT 'B1-F01-L05', 'closed', 'web', 1, 12, 'locker closed', '192.0.2.14'
  UNION ALL SELECT 'B1-F01-L02', 'unlock_requested', 'web', 1, 18, 'unlock requested', '192.0.2.11'
  UNION ALL SELECT 'B1-F01-L03', 'access_denied', 'mobile', 0, 24, 'denied mobile access', '192.0.2.12'
  UNION ALL SELECT 'B1-F01-L06', 'unlocked', 'rfid', 1, 30, 'successful RFID unlock', '192.0.2.15'
  UNION ALL SELECT 'B1-F01-L07', 'access_denied', 'web', 0, 36, 'denied web access', '192.0.2.16'
  UNION ALL SELECT 'B1-F01-L08', 'opened', 'mobile', 1, 42, 'locker opened', '192.0.2.17'
  UNION ALL SELECT 'B1-F01-L09', 'closed', 'mobile', 1, 48, 'locker closed', '192.0.2.17'
  UNION ALL SELECT 'B1-F01-L10', 'unlock_requested', 'web', 1, 55, 'unlock requested', '192.0.2.18'
  UNION ALL SELECT 'B1-F01-L11', 'access_denied', 'rfid', 0, 62, 'denied RFID access', '192.0.2.19'
  UNION ALL SELECT 'B1-F01-L12', 'unlocked', 'web', 1, 68, 'successful web unlock', '192.0.2.20'
  UNION ALL SELECT 'B1-F01-L13', 'opened', 'rfid', 1, 74, 'locker opened', '192.0.2.21'
  UNION ALL SELECT 'B1-F01-L14', 'forced_open', 'system', 0, 81, 'forced-open alert', '192.0.2.22'
  UNION ALL SELECT 'B1-F01-L15', 'closed', 'web', 1, 87, 'locker closed', '192.0.2.23'
) AS demo
INNER JOIN lockers l ON l.locker_number = demo.locker_number;

INSERT INTO maintenance_reports (
  locker_id, reported_by, issue_type, priority, description, status,
  reported_at, resolved_at, resolution_notes
)
SELECT
  l.id,
  @demo_user_id,
  demo.issue_type,
  demo.priority,
  CONCAT('DEMO ANALYTICS SEED: ', demo.description),
  demo.status,
  DATE_SUB(@demo_end_at, INTERVAL demo.days_ago DAY),
  CASE WHEN demo.status IN ('resolved', 'closed')
    THEN DATE_SUB(@demo_end_at, INTERVAL (demo.days_ago - 1) DAY)
    ELSE NULL
  END,
  CASE WHEN demo.status IN ('resolved', 'closed')
    THEN 'DEMO ANALYTICS SEED: Sample resolution for reporting.'
    ELSE NULL
  END
FROM (
  SELECT 'B1-F01-L01' AS locker_number, 'lock' AS issue_type, 'high' AS priority, 'Lock response was delayed.' AS description, 'resolved' AS status, 5 AS days_ago
  UNION ALL SELECT 'B1-F01-L02', 'door', 'urgent', 'Door sensor needs inspection.', 'investigating', 20
  UNION ALL SELECT 'B1-F01-L03', 'network', 'normal', 'Intermittent connection reported.', 'open', 35
  UNION ALL SELECT 'B1-F01-L04', 'screen', 'low', 'Display brightness is reduced.', 'closed', 55
  UNION ALL SELECT 'B1-F01-L05', 'power', 'high', 'Power connection needs inspection.', 'resolved', 72
  UNION ALL SELECT 'B1-F01-L06', 'other', 'normal', 'Routine inspection requested.', 'open', 87
) AS demo
INNER JOIN lockers l ON l.locker_number = demo.locker_number;

INSERT INTO login_activity (
  user_id, identifier, was_successful, failure_reason, ip_address, attempted_at
)
VALUES
  (@demo_user_id, @demo_email, TRUE, NULL, '192.0.2.10', DATE_SUB(@demo_end_at, INTERVAL 1 DAY)),
  (@demo_user_id, @demo_email, FALSE, 'DEMO ANALYTICS SEED: invalid_password', '192.0.2.11', DATE_SUB(@demo_end_at, INTERVAL 4 DAY)),
  (@demo_user_id, @demo_email, TRUE, NULL, '192.0.2.10', DATE_SUB(@demo_end_at, INTERVAL 12 DAY)),
  (@demo_user_id, @demo_email, FALSE, 'DEMO ANALYTICS SEED: invalid_password', '192.0.2.12', DATE_SUB(@demo_end_at, INTERVAL 31 DAY)),
  (@demo_user_id, @demo_email, TRUE, NULL, '192.0.2.10', DATE_SUB(@demo_end_at, INTERVAL 58 DAY)),
  (@demo_user_id, @demo_email, FALSE, 'DEMO ANALYTICS SEED: invalid_password', '192.0.2.13', DATE_SUB(@demo_end_at, INTERVAL 76 DAY)),
  (@demo_user_id, @demo_email, TRUE, NULL, '192.0.2.10', DATE_SUB(@demo_end_at, INTERVAL 87 DAY));

INSERT INTO admin_audit_logs (
  admin_id, action, target_type, target_id, details, ip_address, occurred_at
)
SELECT
  @demo_admin_id,
  demo.action,
  demo.target_type, 
  demo.target_id,
  CONCAT('DEMO ANALYTICS SEED: ', demo.details),
  demo.ip_address,
  DATE_SUB(@demo_end_at, INTERVAL demo.days_ago DAY)
FROM (
  SELECT 'create_locker' AS action, 'locker' AS target_type, 'DEMO-LOCKER-001' AS target_id, 'Created sample locker for reporting.' AS details, '192.0.2.20' AS ip_address, 1 AS days_ago
  UNION ALL SELECT 'update_locker_status', 'locker', 'DEMO-LOCKER-002', 'Updated sample locker status.', '192.0.2.20', 9
  UNION ALL SELECT 'resolve_report', 'maintenance_report', 'DEMO-REPORT-001', 'Resolved sample maintenance report.', '192.0.2.21', 21
  UNION ALL SELECT 'update_reservation', 'reservation', 'DEMO-RESERVATION-001', 'Approved sample reservation.', '192.0.2.20', 37
  UNION ALL SELECT 'unassign_locker', 'assignment', 'DEMO-ASSIGNMENT-001', 'Released sample locker assignment.', '192.0.2.22', 59
  UNION ALL SELECT 'update_locker_status', 'locker', 'DEMO-LOCKER-003', 'Marked sample locker for maintenance.', '192.0.2.21', 73
  UNION ALL SELECT 'resolve_report', 'maintenance_report', 'DEMO-REPORT-002', 'Closed sample maintenance report.', '192.0.2.22', 87
) AS demo
WHERE @demo_admin_id IS NOT NULL;

COMMIT;

-- To remove only these demo records later, run database/cleanup_demo_analytics.sql.
